// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { GenerationNotice } from "./GenerationNotice";
import { useProjectStore } from "../state/projectStore";

describe("GenerationNotice", () => {
  beforeEach(() => {
    useProjectStore.setState({ slowGeneration: false });
  });

  it("no muestra nada en una generación normal", () => {
    render(<GenerationNotice />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("avisa cuando la generación tarda más de lo habitual", () => {
    render(<GenerationNotice />);

    act(() => {
      useProjectStore.getState().setSlowGeneration(true);
    });

    expect(screen.getByRole("status")).toHaveTextContent(/tardar/i);
  });
});
