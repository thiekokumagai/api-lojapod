import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';
import {
  ACTIVE_ROUTE_ORDER_STATUSES,
  firstName,
  firstNamesMatch,
  formatCourierPhone,
  isRouteExpired,
  isValidCourierPhone,
  normalizeCourierPhone,
  readRouteMetadata,
  toRouteMetadataJson,
} from '../utils/public-route';

export interface AcceptPublicCourierRouteInput {
  name: string;
  phone: string;
}

/**
 * "Entrar" na rota pelo link (nome + telefone). O telefone identifica o motoboy:
 * - Rota aberta: procura o motoboy pelo telefone na loja da rota (cria se não existir), bloqueia inativo
 *   e quem já tem outra rota em andamento, e atribui. Se dois aceitarem juntos, só um ganha.
 * - Rota já do mesmo telefone (e o primeiro nome confere): confirma o acesso (inclusive ao trocar de celular).
 * - Rota de outro telefone: recusa.
 */
@Injectable()
export class AcceptPublicCourierRouteUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  async execute(token: string, input: AcceptPublicCourierRouteInput) {
    const name = (input?.name ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 2) throw new BadRequestException('Informe seu nome.');
    if (!isValidCourierPhone(input?.phone))
      throw new BadRequestException('Informe um telefone com DDD.');
    const phoneDigits = normalizeCourierPhone(input.phone);

    if (!token || typeof token !== 'string')
      throw new NotFoundException('Rota não encontrada');
    const route = await this.prisma.courierTransaction.findFirst({
      where: { publicToken: token, type: 'FEE' },
      select: {
        id: true,
        storeId: true,
        courierId: true,
        createdAt: true,
        routeMetadata: true,
        courier: {
          select: { id: true, name: true, phone: true, isActive: true },
        },
      },
    });
    if (!route) throw new NotFoundException('Rota não encontrada');

    const meta = readRouteMetadata(route.routeMetadata);
    if (isRouteExpired(meta, route.createdAt))
      throw new GoneException('Esta rota expirou após 48 horas');

    // Rota já tem dono: só o mesmo motoboy (telefone + primeiro nome) entra de novo.
    if (route.courierId && route.courier) {
      const samePhone =
        normalizeCourierPhone(route.courier.phone) === phoneDigits;
      if (!samePhone) {
        throw new ConflictException(
          `Rota já aceita por ${firstName(route.courier.name)}.`,
        );
      }
      if (!firstNamesMatch(route.courier.name, name)) {
        throw new ForbiddenException('Dados não conferem, fale com a loja.');
      }
      if (!route.courier.isActive) {
        throw new ForbiddenException(
          'Seu cadastro está desativado, fale com a loja.',
        );
      }
      return {
        resumed: true,
        ...this.access(route.courier),
      };
    }

    // Rota aberta: o motoboy é procurado só na loja da rota.
    const storeCouriers = await this.prisma.courier.findMany({
      where: { storeId: route.storeId ?? null },
      select: { id: true, name: true, phone: true, isActive: true },
    });
    const matches = storeCouriers.filter(
      (c) => normalizeCourierPhone(c.phone) === phoneDigits,
    );
    let courier = matches.find((c) => c.isActive) ?? matches[0] ?? null;

    if (courier && !courier.isActive) {
      throw new ForbiddenException(
        'Seu cadastro está desativado, fale com a loja.',
      );
    }

    if (courier) {
      const activeRoute = await this.prisma.courierTransaction.findFirst({
        where: {
          courierId: courier.id,
          type: 'FEE',
          id: { not: route.id },
          orders: {
            some: { status: { in: [...ACTIVE_ROUTE_ORDER_STATUSES] } },
          },
        },
        select: { id: true },
      });
      if (activeRoute) {
        throw new ConflictException(
          'Você já tem uma rota em andamento. Termine ela antes de pegar outra.',
        );
      }
    } else {
      courier = await this.prisma.courier.create({
        data: {
          name,
          phone: formatCourierPhone(phoneDigits),
          isActive: true,
          storeId: route.storeId ?? null,
        },
        select: { id: true, name: true, phone: true, isActive: true },
      });
    }

    const acceptedAt = new Date().toISOString();
    // Condicional: se alguém aceitou ao mesmo tempo, só um grava.
    const res = await this.prisma.courierTransaction.updateMany({
      where: { id: route.id, courierId: null },
      data: {
        courierId: courier.id,
        routeMetadata: toRouteMetadataJson({
          ...meta,
          status: 'ASSIGNED',
          acceptedAt,
        }),
      },
    });
    if (res.count === 0) {
      const winner = await this.prisma.courierTransaction.findFirst({
        where: { id: route.id },
        select: { courier: { select: { name: true } } },
      });
      throw new ConflictException(
        `Rota já aceita por ${firstName(winner?.courier?.name)}.`,
      );
    }

    this.eventsGateway.notifyOrderUpdated({
      id: 'route_updated',
      storeId: route.storeId ?? undefined,
    });

    return {
      resumed: false,
      ...this.access(courier),
    };
  }

  /** Nome e telefone COMO ESTÃO NO CADASTRO (o motoboy é achado pelo telefone e pode ter digitado outro nome). */
  private access(courier: { id: string; name: string; phone: string }) {
    return {
      courier: { id: courier.id, name: courier.name, phone: courier.phone },
    };
  }
}
