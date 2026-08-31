import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./load-ts.mjs";

const money = await loadModule("db/money.ts");
const { parseAmountToMinor, formatMinor, sumMinor, weightedMinor, toLegacyFloat } = money;

test("lê o formato brasileiro com milhar e decimal", () => {
  assert.equal(parseAmountToMinor("1.234,56"), 123456);
  assert.equal(parseAmountToMinor("R$ 1.234,56"), 123456);
  assert.equal(parseAmountToMinor("1234,56"), 123456);
  assert.equal(parseAmountToMinor("12,5"), 1250);
  assert.equal(parseAmountToMinor("1.234.567,89"), 123456789);
});

test("lê o formato com ponto decimal", () => {
  assert.equal(parseAmountToMinor("1,234.56"), 123456);
  assert.equal(parseAmountToMinor("1234.56"), 123456);
  assert.equal(parseAmountToMinor("12.5"), 1250);
  assert.equal(parseAmountToMinor(1234.56), 123456);
});

// "1.234" num CRM brasileiro é mil duzentos e trinta e quatro, não um e pouco.
test("trata separador único com três dígitos como milhar", () => {
  assert.equal(parseAmountToMinor("1.234"), 123400);
  assert.equal(parseAmountToMinor("1,234"), 123400);
  assert.equal(parseAmountToMinor("1234"), 123400);
});

test("aceita vazio, zero e negativo", () => {
  assert.equal(parseAmountToMinor(""), 0);
  assert.equal(parseAmountToMinor("0"), 0);
  assert.equal(parseAmountToMinor("-1.234,56"), -123456);
});

test("moedas sem casas decimais não ganham centavos", () => {
  assert.equal(parseAmountToMinor("1500", "PYG"), 1500);
  assert.equal(parseAmountToMinor("1500", "JPY"), 1500);
  assert.equal(parseAmountToMinor("1500", "BRL"), 150000);
});

// O motivo de existir este módulo: em ponto flutuante, 0.1 + 0.2 !== 0.3.
test("somar muitos valores não acumula erro de ponto flutuante", () => {
  const cem = Array.from({ length: 100 }, () => ({ amountMinor: parseAmountToMinor("0,10"), currency: "BRL" }));
  assert.equal(sumMinor(cem).get("BRL"), 1000); // exatamente R$ 10,00

  const emFloat = Array.from({ length: 100 }, () => 0.1).reduce((total, value) => total + value, 0);
  assert.notEqual(emFloat, 10, "o modelo antigo em real erra este total");
});

test("moedas diferentes não são somadas em um total único", () => {
  const totais = sumMinor([
    { amountMinor: 10000, currency: "BRL" },
    { amountMinor: 5000, currency: "USD" },
    { amountMinor: 2500, currency: "BRL" },
  ]);
  assert.equal(totais.size, 2);
  assert.equal(totais.get("BRL"), 12500);
  assert.equal(totais.get("USD"), 5000);
});

test("previsão ponderada arredonda em centavos e respeita os limites", () => {
  assert.equal(weightedMinor(100000, 70), 70000);
  assert.equal(weightedMinor(33333, 33), 11000);
  assert.equal(weightedMinor(100000, 0), 0);
  assert.equal(weightedMinor(100000, 100), 100000);
  assert.equal(weightedMinor(100000, 150), 100000, "probabilidade acima de 100 é limitada");
  assert.equal(weightedMinor(100000, -10), 0);
});

test("formata e converte de volta para o campo real legado", () => {
  assert.equal(formatMinor(123456, "BRL").replace(/ /g, " "), "R$ 1.234,56");
  assert.equal(toLegacyFloat(123456, "BRL"), 1234.56);
  assert.equal(toLegacyFloat(1500, "PYG"), 1500);
});

test("valor não numérico é recusado em vez de virar zero silencioso", () => {
  assert.throws(() => parseAmountToMinor(Number.NaN), money.MoneyError);
  assert.throws(() => parseAmountToMinor(Number.POSITIVE_INFINITY), money.MoneyError);
  for (const value of ["abc", "12abc", "-", "1e8", "12-3", Number.MAX_SAFE_INTEGER]) assert.throws(() => parseAmountToMinor(value), money.MoneyError);
});
