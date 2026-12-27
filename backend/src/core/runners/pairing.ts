import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { DeviceDescription, PairingState } from "./protocol.js";

export const PAIRING_TTL_MS = 5 * 60_000;
/** Requests come without a session: there is a limit to how many are kept. */
const MAX_REQUESTS = 500;

export interface PairingRequest extends DeviceDescription {
  /** Of the token that the Agent made and keeps. It opens nothing until someone allows it. */
  prefix: string;
  hash: string;
  /** Made by the page of Qualnexa that asked the Agent to connect, to find this request. */
  request?: string | undefined;
}

/** What an administrator sees before allowing it. */
export interface PairingView extends Omit<DeviceDescription, "deviceId"> {
  status: PairingState;
  expiresAt: string;
}

interface Pairing extends PairingRequest {
  status: PairingState | "ALLOWING";
  expiresAt: number;
}

/**
 * Requests of Agents to be connected. Short-lived, so only in memory: a
 * restart of the server ends them and the Agent asks for another.
 */
export class Pairings {
  private readonly requests = new Map<string, Pairing>();

  constructor(private readonly now: () => number) {}

  /** The id is what the browser opens: it cannot be guessed, and it gives nothing by itself. */
  create(request: PairingRequest): { id: string; expiresAt: string } | undefined {
    // One that ended is kept another while to say how it ended.
    for (const [id, pairing] of this.requests) if (pairing.expiresAt + PAIRING_TTL_MS <= this.now()) this.requests.delete(id);
    if (this.requests.size >= MAX_REQUESTS) return undefined;
    const id = randomBytes(24).toString("base64url");
    const expiresAt = this.now() + PAIRING_TTL_MS;
    this.requests.set(id, { ...request, status: "PENDING", expiresAt });
    return { id, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** The one that an Agent began for that page, while it can be allowed. */
  find(request: string): string | undefined {
    return [...this.requests].findLast(([, pairing]) => pairing.request === request && this.stateOf(pairing) === "PENDING")?.[0];
  }

  view(id: string): PairingView | undefined {
    const pairing = this.requests.get(id);
    if (!pairing) return undefined;
    const { name, platform, arch, agentVersion, engineVersion } = pairing;
    return { name, platform, arch, agentVersion, engineVersion, status: this.stateOf(pairing), expiresAt: new Date(pairing.expiresAt).toISOString() };
  }

  /** How it goes, only for the Agent that began it. */
  stateFor(id: string, token: string): PairingState | undefined {
    const pairing = this.owned(id, token);
    return pairing && this.stateOf(pairing);
  }

  cancel(id: string, token: string): void {
    const pairing = this.owned(id, token);
    if (pairing?.status === "PENDING") pairing.status = "DENIED";
  }

  /** Allows it once: `register` runs for one of two people who press it at the same time. */
  async allow<T>(id: string, register: (request: PairingRequest) => Promise<T>): Promise<T | PairingState | undefined> {
    const pairing = this.requests.get(id);
    if (!pairing) return undefined;
    if (this.stateOf(pairing) !== "PENDING" || pairing.status === "ALLOWING") return pairing.status === "ALLOWING" ? "AUTHORIZED" : this.stateOf(pairing);
    pairing.status = "ALLOWING";
    try {
      const registered = await register(pairing);
      pairing.status = "AUTHORIZED";
      return registered;
    } catch (error) {
      pairing.status = "PENDING";
      throw error;
    }
  }

  deny(id: string): PairingState | undefined {
    const pairing = this.requests.get(id);
    if (!pairing) return undefined;
    if (this.stateOf(pairing) === "PENDING" && pairing.status === "PENDING") pairing.status = "DENIED";
    return this.stateOf(pairing);
  }

  private stateOf(pairing: Pairing): PairingState {
    if (pairing.status === "ALLOWING") return "PENDING";
    return pairing.status === "PENDING" && pairing.expiresAt <= this.now() ? "EXPIRED" : pairing.status;
  }

  private owned(id: string, token: string): Pairing | undefined {
    const pairing = this.requests.get(id);
    return pairing && timingSafeEqual(Buffer.from(pairing.hash, "hex"), createHash("sha256").update(token).digest()) ? pairing : undefined;
  }
}
