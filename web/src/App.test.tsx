import { render, screen } from "@testing-library/react";
import App from "./App";

describe("App shell", () => {
  it("shows the three workspace panels", () => {
    render(<App />);
    for (const name of ["Rubric", "Answer", "Results"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
  });

  it("has one main landmark and a level-one heading", () => {
    render(<App />);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Rubriq" })).toBeInTheDocument();
  });
});
