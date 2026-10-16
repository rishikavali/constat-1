import { beforeEach, expect, it, vi } from "vitest";
import { CancellationRejected } from "../src/lib/razorpay/cancellation-error";
import { stopDeletionSubscription, type DeletionSubscription } from "../src/lib/site-deletion";
import { resolveProjectSelection } from "../src/lib/project-selection";
const link: DeletionSubscription = { key: "test:sub_fixture", mode: "test", linkId: "link", subscriptionId: "sub_fixture", planId: "plan", quantity: 1, dispatched: false, confirmed: false };
const io = { read: vi.fn(), cancel: vi.fn(), claim: vi.fn(), rejected: vi.fn(), confirm: vi.fn() };
beforeEach(() => { vi.resetAllMocks(); io.claim.mockResolvedValue(true); io.read.mockResolvedValue({ status: "cancelled" }); });
it("cancels once and requires a fresh terminal provider read before cleanup", async () => {
  io.read.mockResolvedValueOnce({ status: "active" });
  await stopDeletionSubscription(link, io);
  expect(io.cancel).toHaveBeenCalledTimes(1); expect(io.read).toHaveBeenCalledTimes(2); expect(io.confirm).toHaveBeenCalledWith("cancelled");
});
it("preserves uncertain cancellation and reconciles it without a blind retry", async () => {
  io.read.mockResolvedValue({ status: "paused" }); io.cancel.mockRejectedValue(new Error("timeout"));
  await expect(stopDeletionSubscription(link, io)).rejects.toThrow("could not be confirmed");
  expect(io.rejected).not.toHaveBeenCalled(); expect(io.confirm).not.toHaveBeenCalled();
  await expect(stopDeletionSubscription({ ...link, dispatched: true }, io)).rejects.toThrow("pending");
  expect(io.cancel).toHaveBeenCalledTimes(1);
  io.read.mockResolvedValue({ status: "cancelled" });
  await stopDeletionSubscription({ ...link, dispatched: true }, io);
  expect(io.confirm).toHaveBeenCalledWith("cancelled"); expect(io.cancel).toHaveBeenCalledTimes(1);
});
it("releases only a definite rejection for a safe retry", async () => {
  io.read.mockResolvedValue({ status: "active" }); io.cancel.mockRejectedValue(new CancellationRejected("rejected"));
  await expect(stopDeletionSubscription(link, io)).rejects.toThrow("rejected");
  expect(io.rejected).toHaveBeenCalledTimes(1); expect(io.confirm).not.toHaveBeenCalled();
});
it.each(["expired", "completed", "cancelled"])("does not cancel an already %s subscription", async status => {
  io.read.mockResolvedValue({ status }); await stopDeletionSubscription(link, io);
  expect(io.cancel).not.toHaveBeenCalled(); expect(io.confirm).toHaveBeenCalledWith(status);
});
it("concurrent requests do not both dispatch and active responses never confirm deletion", async () => {
  io.read.mockResolvedValue({ status: "active" }); io.claim.mockResolvedValue(false);
  await expect(stopDeletionSubscription(link, io)).rejects.toThrow("pending"); expect(io.cancel).not.toHaveBeenCalled();
  io.claim.mockResolvedValue(true); await expect(stopDeletionSubscription(link, io)).rejects.toThrow("not confirmed"); expect(io.confirm).not.toHaveBeenCalled();
});
it("selected-site deletion selects another active site or the existing empty state", () => {
  expect(resolveProjectSelection([{ id: "completed", status: "completed" }, { id: "other", status: "active" }], "deleted")).toBe("other");
  expect(resolveProjectSelection([{ id: "completed", status: "completed" }], "deleted")).toBe("");
  expect(resolveProjectSelection([{ id: "history", status: "completed" }], "history")).toBe("history");
});
