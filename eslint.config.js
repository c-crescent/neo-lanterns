import js from "@eslint/js";
import tseslint from "typescript-eslint";

// Math functions whose results are implementation-approximated per the ECMAScript
// spec and may differ between JS engines. Basic + - * / % and sqrt are exact.
const NONDETERMINISTIC_MATH = [
  "random",
  "hypot",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sinh",
  "cosh",
  "tanh",
  "asinh",
  "acosh",
  "atanh",
  "exp",
  "expm1",
  "log",
  "log1p",
  "log2",
  "log10",
  "pow",
  "cbrt",
];

export default tseslint.config(
  { ignores: ["dist", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        ...NONDETERMINISTIC_MATH.map((property) => ({
          object: "Math",
          property,
          message: "Not deterministic across engines. Use Rng or exact arithmetic.",
        })),
        { object: "Date", property: "now", message: "Wall-clock time breaks determinism." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "NewExpression[callee.name='Date']", message: "Wall-clock time breaks determinism." },
        {
          selector: "BinaryExpression[operator='**']",
          message: "** is implementation-approximated; multiply explicitly.",
        },
      ],
    },
  },
);
