import { describe, expect, it, vi } from "vitest";
import { RESIZE_MESSAGE_TYPE, resizeMessage, startResizer, type ResizeMessage, type ResizerEnvironment } from "./resizer";

type Captured = { message: ResizeMessage; targetOrigin: string };

function makeEnv() {
  const sent: Captured[] = [];
  let height = 100;
  let observerCallback: (() => void) | null = null;
  let disconnected = false;
  const env: ResizerEnvironment = {
    parent: { postMessage: (message, targetOrigin) => sent.push({ message, targetOrigin }) },
    measure: () => height,
    observe: (callback) => {
      observerCallback = callback;
      return {
        disconnect: () => {
          disconnected = true;
        },
      };
    },
  };
  return {
    env,
    sent,
    setHeight: (h: number) => {
      height = h;
    },
    trigger: () => observerCallback?.(),
    wasDisconnected: () => disconnected,
  };
}

describe("resizeMessage", () => {
  it("ne renvoie une valeur que pour une hauteur finie et strictement positive", () => {
    expect(resizeMessage(0)).toBeNull();
    expect(resizeMessage(-1)).toBeNull();
    expect(resizeMessage(Number.NaN)).toBeNull();
    expect(resizeMessage(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("arrondit la hauteur au pixel entier supérieur", () => {
    expect(resizeMessage(10.4)).toEqual({ type: RESIZE_MESSAGE_TYPE, height: 11 });
    expect(resizeMessage(200)).toEqual({ type: RESIZE_MESSAGE_TYPE, height: 200 });
  });
});

describe("startResizer", () => {
  it("annonce la hauteur dès le chargement, puis seulement quand elle change", () => {
    const { env, sent, trigger, setHeight } = makeEnv();
    startResizer(env);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({ message: { type: RESIZE_MESSAGE_TYPE, height: 100 }, targetOrigin: "*" });

    trigger(); // hauteur inchangée : rien de plus
    expect(sent).toHaveLength(1);

    setHeight(200);
    trigger();
    expect(sent).toHaveLength(2);
    expect(sent[1].message).toEqual({ type: RESIZE_MESSAGE_TYPE, height: 200 });
  });

  it("ne transmet que le type de message et la hauteur, jamais d'autre donnée", () => {
    const { env, sent, trigger, setHeight } = makeEnv();
    startResizer(env);
    setHeight(350);
    trigger();

    for (const { message } of sent) {
      expect(Object.keys(message).sort()).toEqual(["height", "type"]);
      expect(message.type).toBe(RESIZE_MESSAGE_TYPE);
      expect(typeof message.height).toBe("number");
    }
    expect(sent[sent.length - 1].message).toEqual({ type: RESIZE_MESSAGE_TYPE, height: 350 });
  });

  it("arrête l'observation quand la fonction d'arrêt est appelée", () => {
    const { env, wasDisconnected } = makeEnv();
    const stop = startResizer(env);
    expect(wasDisconnected()).toBe(false);
    stop();
    expect(wasDisconnected()).toBe(true);
  });

  it("hors d'un cadre (parent null), n'envoie rien et retourne un arrêt inoffensif", () => {
    const observe = vi.fn();
    const stop = startResizer({ parent: null, measure: () => 100, observe });
    expect(observe).not.toHaveBeenCalled();
    expect(() => stop()).not.toThrow();
  });
});
