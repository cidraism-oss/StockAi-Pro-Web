const bands = [
  [1878600, 666339, 45],
  [887000, 259783, 41],
  [695800, 185215, 39],
  [530200, 125599, 36],
  [383100, 79998, 31],
  [245100, 44118, 26],
  [0, 0, 18]
];

export function cents(value: string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) {
    throw Error("Check rand amounts");
  }

  return Math.round(Number(value) * 100);
}

export function draft(
  month: string,
  salary: number,
  commission: number,
  uifBase: number,
  sdlBase: number,
  age: string
) {
  if (
    !/^202(6-(0[3-9]|1[012])|7-0[12])$/.test(month)
  ) {
    throw Error("Outside the 2027 tax year");
  }

  if (
    ![salary, commission, uifBase, sdlBase].every(
      n =>
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n < 1e10
    )
  ) {
    throw Error("Review amounts and refunds");
  }

  const gross = salary + commission;

  if (
    Math.max(uifBase, sdlBase) > gross ||
    !["1", "2", "3"].includes(age)
  ) {
    throw Error("Check taxable bases and age");
  }

  const annual = gross * 12;

  const [floor, base, rate] = bands.find(
    ([f]) => annual >= f * 100
  )!;

  const rebate = [
    17820,
    27585,
    30834
  ][Number(age) - 1];

  const paye = Math.max(
    0,
    Math.round(
      (
        (base - rebate) * 10000 +
        (annual - floor * 100) * rate
      ) / 1200
    )
  );

  const uif = Math.round(
    Math.min(uifBase, 1771200) / 100
  );

  const sdl = Math.round(sdlBase / 100);

  return {
    salary,
    commission,
    gross,
    paye,
    uif,
    net: gross - paye - uif,
    employerUIF: uif,
    sdl,
    employerCost: gross + uif + sdl
  };
}

export function vat(
  sales: number,
  purchases: number
) {
  const output = Math.round(
    sales * 15 / 115
  );

  const input = Math.round(
    purchases * 15 / 115
  );

  return {
    output,
    input,
    difference: output - input
  };
}
