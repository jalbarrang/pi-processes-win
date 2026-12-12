import { expect } from "vitest";
import { describeEval } from "vitest-evals";

import { createProcessesHarness } from "./harness";

const harness = createProcessesHarness("smoke");

describeEval("eval setup smoke", { harness }, (it) => {
  it("reaches the model with the processes extension loaded", async ({
    run,
  }) => {
    const result = await run("Reply with exactly: ok");

    expect(result.output.response.trim().toLowerCase()).toContain("ok");

    expect(result.output.activeTools).toContain("process");
  });
});
