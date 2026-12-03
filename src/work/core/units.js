// Units are written: 2h, 16GB, 20%, 400 USD. A bare number where a unit is expected is refused.
// The same sources are in schemas/*.json.

const number = (text) => Number.parseInt(text, 10);
const SECOND_MS = { s: 1_000, m: 60_000, h: 3_600_000 };

export const UNITS = {
  time: {
    source: '^[1-9][0-9]{0,3}[smh]$',
    takes: 'a time with its unit, as 90m or 2h',
    units: 's for seconds, m for minutes, h for hours',
    read: (text) => ({ ms: number(text) * SECOND_MS[text.at(-1)], written: text }),
  },
  memory: {
    source: '^[1-9][0-9]{0,5}(?:MB|GB)$',
    takes: 'a size with its unit, as 512MB or 16GB',
    units: 'MB or GB',
    read: (text) => ({ megabytes: number(text) * (text.endsWith('GB') ? 1024 : 1), written: text }),
  },
  share: {
    source: '^[1-9][0-9]?%$',
    takes: 'a share with its sign, as 20%',
    units: '% of the whole, 1% to 99%',
    read: (text) => ({ percent: number(text), written: text }),
  },
  money: {
    source: '^[1-9][0-9]{0,6} USD$',
    takes: 'an amount with its currency, as 400 USD',
    units: 'USD, what the usage is counted in',
    read: (text) => ({ amount: number(text), currency: 'USD', written: text }),
  },
};
