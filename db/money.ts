/**
 * Valores monetários em unidades menores (centavos), como inteiros.
 *
 * O schema atual guarda dinheiro em `real`. Ponto flutuante binário não representa
 * `0.1` exatamente, então somas de muitas linhas divergem do que o usuário vê:
 * `0.1 + 0.2 !== 0.3`. Em previsão ponderada e fechamento de metas o erro acumula.
 *
 * As entidades novas usam `amountMinor: integer` + `currency: text`. A conversão
 * acontece só na borda: entrada do usuário e formatação para exibição.
 */

/** Moedas suportadas e quantas casas decimais cada uma tem. */
const EXPONENTS: Record<string, number> = { BRL: 2, USD: 2, EUR: 2, GBP: 2, PYG: 0, CLP: 0, JPY: 0 };
export const DEFAULT_CURRENCY = "BRL";

export function currencyExponent(currency: string) {
  return EXPONENTS[currency.toUpperCase()] ?? 2;
}

export function isSupportedCurrency(currency: string) {
  return currency.toUpperCase() in EXPONENTS;
}

export class MoneyError extends Error {}

/**
 * Converte o que o usuário digitou em unidades menores.
 *
 * Aceita as formas usadas no Brasil e a notação com ponto: `1.234,56`, `1234,56`,
 * `1,234.56`, `1234.56`, `R$ 1.234,56`. A ambiguidade entre separador de milhar e
 * decimal é resolvida pelo último separador presente.
 */
export function parseAmountToMinor(input: string | number, currency = DEFAULT_CURRENCY): number {
  const exponent = currencyExponent(currency);
  const factor = 10 ** exponent;

  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new MoneyError("Informe um valor numérico válido.");
    const minor = Math.round(input * factor);
    if (!Number.isSafeInteger(minor)) throw new MoneyError("O valor informado está fora do intervalo permitido.");
    return minor;
  }

  if (!input.trim()) return 0;
  const cleaned = input.trim().replace(/^(?:R\$|US\$|BRL|USD|EUR|GBP|JPY|CLP|PYG|[$€£¥])\s*/i, "").replace(/\s/g, "");
  if (!/^-?\d[\d.,]*$/.test(cleaned)) throw new MoneyError("Informe um valor numérico válido.");

  const negative = cleaned.startsWith("-");
  const digitsAndSeparators = cleaned.replace(/-/g, "");
  const commas = (digitsAndSeparators.match(/,/g) || []).length;
  const dots = (digitsAndSeparators.match(/\./g) || []).length;

  // Qual separador é o decimal:
  // - os dois presentes  → o que aparece por último ("1.234,56" e "1,234.56");
  // - só um, repetido    → é agrupamento de milhar ("1.234.567");
  // - só um, com exatos 3 dígitos depois → agrupamento ("1.234" são mil duzentos e trinta e quatro);
  // - caso contrário     → decimal ("1234,56", "12.5").
  let decimalSeparator = "";
  if (commas && dots) {
    decimalSeparator = digitsAndSeparators.lastIndexOf(",") > digitsAndSeparators.lastIndexOf(".") ? "," : ".";
  } else if (commas === 1 || dots === 1) {
    const separator = commas === 1 ? "," : ".";
    const after = digitsAndSeparators.slice(digitsAndSeparators.lastIndexOf(separator) + 1);
    if (after.length !== 3) decimalSeparator = separator;
  }

  const normalized = decimalSeparator
    ? (() => {
        const at = digitsAndSeparators.lastIndexOf(decimalSeparator);
        const integerPart = digitsAndSeparators.slice(0, at).replace(/[.,]/g, "") || "0";
        return `${integerPart}.${digitsAndSeparators.slice(at + 1)}`;
      })()
    : digitsAndSeparators.replace(/[.,]/g, "");

  const value = Number(normalized) * (negative ? -1 : 1);
  if (!Number.isFinite(value)) throw new MoneyError("Informe um valor numérico válido.");
  const minor = Math.round(value * factor);
  if (!Number.isSafeInteger(minor)) throw new MoneyError("O valor informado está fora do intervalo permitido.");
  return minor;
}

export function formatMinor(amountMinor: number, currency = DEFAULT_CURRENCY, locale = "pt-BR") {
  const exponent = currencyExponent(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(amountMinor / 10 ** exponent);
}

/**
 * Soma valores da mesma moeda. Moedas diferentes **não** são somadas: sem política de
 * conversão documentada, um total misto é um número inventado.
 */
export function sumMinor(items: Array<{ amountMinor: number; currency: string }>) {
  const totals = new Map<string, number>();
  for (const item of items) {
    const currency = item.currency.toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + item.amountMinor);
  }
  return totals;
}

/**
 * Previsão ponderada: valor × probabilidade, arredondado em unidades menores.
 * A probabilidade é inteira de 0 a 100 para não reintroduzir float na regra.
 */
export function weightedMinor(amountMinor: number, probabilityPercent: number) {
  const probability = Math.max(0, Math.min(100, Math.round(probabilityPercent)));
  return Math.round((amountMinor * probability) / 100);
}

/** Conversão para o campo `real` legado, usada durante a coexistência dos dois modelos. */
export function toLegacyFloat(amountMinor: number, currency = DEFAULT_CURRENCY) {
  return amountMinor / 10 ** currencyExponent(currency);
}
