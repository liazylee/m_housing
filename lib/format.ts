export const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const percent = new Intl.NumberFormat("en-IE", { style: "percent", maximumFractionDigits: 0 });

export const chartMoney = (value: number) => `€${Math.round(value / 1000)}k`;

export function pretty(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (match) => match.toUpperCase());
}
