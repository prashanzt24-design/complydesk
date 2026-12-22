import { describe, expect, it } from "vitest";
import { passwordProblems } from "../../src/domain/passwords";

describe("passwordProblems", () => {
  it("accepts a password with upper and lower case letters and a number", () => {
    expect(passwordProblems("Demo@12345")).toEqual([]);
    expect(passwordProblems("Abcdefg1")).toEqual([]);
  });

  it("explains each problem in plain words", () => {
    expect(passwordProblems("abc")).toEqual(["Use at least 8 characters", "Add a capital letter", "Add a number"]);
    expect(passwordProblems("ABCDEFGH1")).toEqual(["Add a lowercase letter"]);
    expect(passwordProblems(" Abcdefg1")).toEqual(["Remove spaces at the start or end"]);
    expect(passwordProblems(`Aa1${"x".repeat(130)}`)).toEqual(["Use at most 128 characters"]);
  });
});
