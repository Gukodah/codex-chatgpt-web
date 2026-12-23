import { ChatGptBrowserWorker } from "../src/adapters/chatgpt-web/browser-worker";
import { expect, test } from "bun:test";
import { assertChatGptModelFamily, selectChatGptModelFamily } from "../src/adapters/chatgpt-web/model-selection";
import type { ChatGptEffortActivation } from "../src/chatgpt-ui/model-picker";

// December 18. Escape commits the explicit four-position selection. On Plus
// ChatGPT can then fold it into Default with five positions and the same model.
function mergedPicker(normalized: boolean) {
  const { createDocument } = require("@mixmark-io/domino") as { createDocument(html: string): Document };
  const document = createDocument(`<button id="control" aria-expanded="true" data-composer-navigation-target="reasoning"
    data-selected-reasoning-effort="none" aria-controls="menu">Select model</button>
    <div id="menu" role="menu" aria-labelledby="control">
      <div role="group" data-merged-picker="true" data-model-picker-view="simple">
        <div data-active="true" aria-hidden="false">
          <div role="menuitem" data-model-picker-view-toggle="true"><div data-menu-row-content>
            <span data-model-selection-label="${normalized ? "gpt-6-2" : "gpt-6-2-instant"}">6.2 Sol</span><span>Instant</span>
          </div></div>
          <span role="status" id="status">Instant, 1 of ${normalized ? 5 : 4}.</span>
          <div data-model-picker-power-slider><span data-orientation="horizontal" aria-disabled="false" data-locked="false">
            <div role="menuitem" data-reasoning-slider="true" aria-describedby="status hint">
              <span role="slider" aria-hidden="true" aria-valuemin="0" aria-valuemax="${normalized ? 4 : 3}" aria-valuenow="0"></span>
            </div>
          </span></div>
        </div>
        <div data-active="false" inert aria-hidden="true">
          <div role="menuitemradio" aria-checked="${normalized}">Default</div>
          <div role="menuitemradio" aria-checked="${!normalized}">GPT-6.2 Sol</div>
        </div>
      </div>
    </div>`);
  const locator = (element: Element) => ({
    evaluate: (read: (node: Element) => unknown) => {
      const previous = globalThis.getComputedStyle;
      try {
        globalThis.getComputedStyle = () => ({} as CSSStyleDeclaration);
        return read(element);
      } finally {
        if (previous) globalThis.getComputedStyle = previous;
        else Reflect.deleteProperty(globalThis, "getComputedStyle");
      }
    },
    getAttribute: async (name: string) => element.getAttribute(name),
    count: async () => 1,
  });
  const activation = {
    menu: {
      ...locator(document.querySelector("#menu")!),
      getByRole: () => locator(document.querySelector('[role="menuitemradio"]:last-child')!),
    },
    slider: locator(document.querySelector('[role="slider"]')!),
  } as unknown as ChatGptEffortActivation;
  return { document, activation, verify: () => assertChatGptModelFamily(activation, "6.2", "low", 0) };
}

test("verified merged Instant needs no advanced model list or reactivation", async () => {
  const { activation } = mergedPicker(true);
  expect(await selectChatGptModelFamily(activation, "6.2", async () => {
    throw new Error("unexpected reactivation");
  }, "low")).toBe(activation);
});

test("merged picker verifies Sol Instant before and after normalization to Default", async () => {
  for (const normalized of [true, false]) {
    const { verify } = mergedPicker(normalized);
    await verify();
  }
});

test("merged picker rejects conflicting evidence even when position zero is selected", async () => {
  for (const normalized of [true, false]) {
    for (const [selector, attribute, value] of [
      ["#control", "data-selected-reasoning-effort", "low"],
      ["[role=slider]", "aria-valuenow", "1"],
      ["[role=menuitemradio]", "aria-checked", String(!normalized)],
      ["[data-model-selection-label]", "data-model-selection-label", "gpt-6-2-thinking-wm"],
      ["[data-model-selection-label]", "text", "6.3 Astra"],
      ["#status", "text", "Light, 1 of 5."],
      ["[data-model-selection-label]", "hidden", ""],
      ["[data-reasoning-slider]", "aria-disabled", "true"],
      ["[data-reasoning-slider]", "aria-describedby", "hint"],
      ["[data-active=true]", "aria-hidden", "true"],
    ] as const) {
      const { document, verify } = mergedPicker(normalized);
      const item = document.querySelector(selector)!;
      if (attribute === "text") item.textContent = value;
      else item.setAttribute(attribute, value);
      await expect(verify()).rejects.toThrow("could not be selected and verified");
    }
  }
});

test("pre-send check reopens the menu when the closed button shortens to Instant", async () => {
  const { activation, document } = mergedPicker(true);
  let open = false;
  let opens = 0;
  let text = "Instant";
  const control = {
    innerText: async () => text,
    getAttribute: async (name: string) => name === "aria-expanded" ? String(open)
      : document.getElementById("control")!.getAttribute(name),
    click: async () => { open = true; opens++; },
  };
  const controls = { filter() { return this; }, count: async () => 1, first: () => control };
  const composer = { locator: () => ({ locator: () => controls }), isEditable: async () => true };
  const worker = Object.assign(Object.create(ChatGptBrowserWorker.prototype), { activeComposer: async () => composer });
  const page = {
    url: () => "https://chatgpt.com/",
    keyboard: { press: async (key: string) => { expect(key).toBe("Escape"); open = false; } },
    locator: (selector: string) => selector === '[id="menu"]'
      ? { ...activation.menu, isVisible: async () => open }
      : { filter() { return this; }, locator: () => activation.slider },
  };
  const mode = {
    modelFamily: "6.2", effort: "low", uiEffortIndex: 0,
    selection: { url: page.url(), label: "6.2 Sol Instant", mergedInstant: true },
  };
  await worker.assertSelectedEffort(page, mode);
  expect(opens).toBe(1);
  expect(open).toBeFalse();
  text = "6.3 Astra Light";
  await expect(worker.assertSelectedEffort(page, mode)).rejects.toMatchObject({ code: "upstream_server_error", retryable: false });
  text = "Instant";
  document.querySelector("[data-model-selection-label]")!.textContent = "6.3 Astra";
  await expect(worker.assertSelectedEffort(page, mode)).rejects.toThrow("could not be selected and verified");
  expect(opens).toBe(2);
  expect(open).toBeFalse();
});

test("bare 6.2 requires matching Instant header, identifier and announcement", async () => {
  const { document, verify } = mergedPicker(false);
  document.querySelector('[role=menuitemradio][aria-checked=true]')!.textContent = "6.2";
  const label = document.querySelector("[data-model-selection-label]")!;
  label.textContent = "6.2";
  label.nextElementSibling!.textContent = "6.2 Instant";
  document.querySelector("[role=slider]")!.setAttribute("aria-valuemax", "2");
  const status = document.querySelector("#status")!;
  status.textContent = "6.2 Instant, 1 of 3.";
  expect(await verify()).toBe("merged");
  label.setAttribute("data-model-selection-label", "gpt-6.2-sol-wm");
  await expect(verify()).rejects.toThrow("could not be selected");
  label.setAttribute("data-model-selection-label", "gpt-6-2-instant");
  status.textContent = "6.2 Sol Light, 1 of 5.";
  await expect(verify()).rejects.toThrow("could not be selected");
});
