/** Item (variação) de produto com as opções carregadas do banco. */
export interface ComboVariationItem {
  id: string;
  stock?: number | null;
  options?: Array<{ option?: { value?: string | null } | null }> | null;
}

export interface ComboVariationChoice {
  productItemId?: string | null;
  variation?: string | null;
}

const optionValues = (item: ComboVariationItem): string[] =>
  (item.options || [])
    .map((o) => o.option?.value?.trim())
    .filter((v): v is string => !!v);

/** Rótulo oficial da variação, montado a partir do banco ("P - Azul"). */
export function comboVariationLabel(item: ComboVariationItem): string {
  return optionValues(item).join(' - ');
}

/**
 * Item do produto escolhido para um componente do combo. Busca só entre os itens deste produto:
 * pelo id ou, sem id, pelo rótulo exato ("A - B" do admin ou "A / B" da loja). Nunca por trecho do texto.
 */
export function findComboVariationItem<T extends ComboVariationItem>(
  items: T[] | null | undefined,
  choice: ComboVariationChoice,
): T | null {
  const withOptions = (items || []).filter((i) => optionValues(i).length > 0);
  if (choice.productItemId) {
    return withOptions.find((i) => i.id === choice.productItemId) || null;
  }
  const target = (choice.variation || '').trim().toLowerCase();
  if (!target) return null;
  return (
    withOptions.find((i) => {
      const values = optionValues(i).map((v) => v.toLowerCase());
      return values.join(' - ') === target || values.join(' / ') === target;
    }) || null
  );
}
