import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  serviceWorkerRetryEventName,
  serviceWorkerStatusEventName
} from "@/features/offline/OfflineStatusIndicator";
import { ServiceWorkerRegistration as ServiceWorkerRegistrationComponent } from "@/features/offline/ServiceWorkerRegistration";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("ServiceWorkerRegistration", () => {
  it.each(["register", "install"])("retries a first %s failure once and surfaces a persistent failure", async (stage) => {
    vi.useFakeTimers();
    vi.stubEnv("NODE_ENV", "production");
    const installing = Object.assign(new EventTarget(), { state: "redundant" });
    const register = vi.fn().mockRejectedValue(new Error("offline installation failed"));
    if (stage === "install") register.mockResolvedValueOnce(Object.assign(new EventTarget(), { installing, waiting: null }));
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: null, register } });
    const status = vi.fn();
    window.addEventListener(serviceWorkerStatusEventName, status);
    const view = render(<ServiceWorkerRegistrationComponent />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    if (stage === "install") installing.dispatchEvent(new Event("statechange"));
    expect(status).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(register).toHaveBeenCalledTimes(2);
    expect(status).toHaveBeenCalledOnce();
    expect(status.mock.calls[0][0].detail).toBe("update-failed");
    view.unmount();
    window.removeEventListener(serviceWorkerStatusEventName, status);
  });

  it("does not start the scheduled retry after leaving the app", async () => {
    vi.useFakeTimers();
    vi.stubEnv("NODE_ENV", "production");
    const register = vi.fn().mockRejectedValue(new Error("temporary"));
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: null, register } });
    const view = render(<ServiceWorkerRegistrationComponent />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    view.unmount();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(register).toHaveBeenCalledOnce();
  });

  it("announces a waiting update without forcing the active worker to take over", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const registration = new EventTarget() as ServiceWorkerRegistration;
    const postMessage = vi.fn();
    Object.defineProperties(registration, {
      installing: { configurable: true, value: null },
      waiting: { configurable: true, value: Object.assign(new EventTarget(), { postMessage }) }
    });
    const register = vi.fn().mockResolvedValue(registration);
    const serviceWorker = { controller: {}, register };
    Object.defineProperty(window.navigator, "serviceWorker", { configurable: true, value: serviceWorker });
    const listener = vi.fn();
    window.addEventListener(serviceWorkerStatusEventName, listener);

    const view = render(<ServiceWorkerRegistrationComponent />);

    await waitFor(() => expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" }));
    await waitFor(() => expect(listener).toHaveBeenCalledOnce());
    expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toBe("update-ready");
    expect(postMessage).not.toHaveBeenCalled();

    view.unmount();
    window.removeEventListener(serviceWorkerStatusEventName, listener);
  });

  it("retries registration after a transient failure", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const registration = Object.assign(new EventTarget(), {
      installing: null,
      waiting: null
    }) as ServiceWorkerRegistration;
    const register = vi.fn()
      .mockRejectedValueOnce(new Error("temporary failure"))
      .mockResolvedValueOnce(registration);
    Object.defineProperty(window.navigator, "serviceWorker", {
      configurable: true,
      value: { controller: {}, register }
    });
    render(<ServiceWorkerRegistrationComponent />);

    await waitFor(() => expect(register).toHaveBeenCalledOnce());
    window.dispatchEvent(new Event(serviceWorkerRetryEventName));
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2));
  });
});
