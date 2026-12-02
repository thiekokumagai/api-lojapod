import { comboVariationLabel, findComboVariationItem } from './combo-variation';

const item = (id: string, values: string[], stock = 5) => ({
  id,
  stock,
  options: values.map((value) => ({ option: { value } })),
});

describe('variação escolhida no combo', () => {
  const items = [
    item('simples', []),
    item('p-azul', ['P', 'Azul']),
    item('gg', ['GG']),
  ];

  it('acha pelo productItemId só entre os itens deste produto', () => {
    expect(findComboVariationItem(items, { productItemId: 'p-azul' })?.id).toBe(
      'p-azul',
    );
    expect(
      findComboVariationItem(items, { productItemId: 'de-outro-produto' }),
    ).toBeNull();
    expect(
      findComboVariationItem(items, { productItemId: 'simples' }),
    ).toBeNull();
  });

  it('acha pelo rótulo exato, no formato do admin e da loja', () => {
    expect(findComboVariationItem(items, { variation: 'p - azul' })?.id).toBe(
      'p-azul',
    );
    expect(findComboVariationItem(items, { variation: 'P / Azul' })?.id).toBe(
      'p-azul',
    );
    expect(findComboVariationItem(items, { variation: 'GG' })?.id).toBe('gg');
  });

  it('não aceita trecho nem texto maior (antes "P - GG" caía em "GG")', () => {
    expect(findComboVariationItem(items, { variation: 'P - GG' })).toBeNull();
    expect(findComboVariationItem(items, { variation: 'P' })).toBeNull();
    expect(findComboVariationItem(items, {})).toBeNull();
  });

  it('rótulo vem do banco', () => {
    expect(comboVariationLabel(item('x', [' P ', 'Azul']))).toBe('P - Azul');
  });
});
