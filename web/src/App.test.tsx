import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { CRITERIA, countWords, highlightAnswer, previewScore, ANSWER } from "./sample";

describe("App shell", () => {
  it("shows the three workspace panels", () => {
    render(<App />);
    for (const name of ["Rubric", "Answer", "Results"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
  });

  it("has one main landmark and a level-one heading named Rubriq", () => {
    render(<App />);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Rubriq" })).toBeInTheDocument();
  });

  it("says plainly that this is a preview with sample data", () => {
    render(<App />);
    expect(screen.getByText(/design preview/i)).toBeInTheDocument();
  });

  it("warns when a quote is not found in the answer", () => {
    render(<App />);
    expect(screen.getByText(/quote not found in the answer/i)).toBeInTheDocument();
  });
});

describe("Theme toggle", () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("applies and remembers a chosen theme", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("rubriq-theme")).toBe("dark");
    await userEvent.click(screen.getByRole("button", { name: "System" }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });
});

describe("Sample data", () => {
  it("scores the sample the way the spec says (75.0, Good)", () => {
    const { overall, verdict } = previewScore(CRITERIA);
    expect(overall).toBeCloseTo(75, 5);
    expect(verdict).toBe("Good");
  });

  it("counts the words it claims to count", () => {
    expect(countWords(ANSWER)).toBeGreaterThan(40);
    expect(countWords(ANSWER)).toBeLessThan(120);
  });

  it("highlights only quotes that exist in the answer", () => {
    const parts = highlightAnswer(ANSWER, ["small molecules", "what a wonderful question"]);
    expect(parts.filter((p) => p.mark).map((p) => p.text)).toEqual(["small molecules"]);
    expect(parts.map((p) => p.text).join("")).toBe(ANSWER);
  });
});
