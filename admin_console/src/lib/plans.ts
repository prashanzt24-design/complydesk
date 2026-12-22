/** Public plan list (prices, limits, seller contact) for the website and billing pages. */
import { useEffect, useState } from "react";
import type { BillingSettings, PlanConfig, PlanLimits } from "@domain/billing";
import { limitText } from "@domain/billing";
import { call } from "./api";
import type { Loadable } from "./hooks";

export interface ListItem {
  code: string;
  label: string;
}

export interface PublicPlans {
  settings: BillingSettings;
  lists: Record<"states" | "industries" | "companyTypes" | "establishmentTypes", ListItem[]>;
}

export function usePublicPlans(): Loadable<PublicPlans | null> {
  const [state, setState] = useState<Loadable<PublicPlans | null>>({ data: null, loading: true, error: null });
  useEffect(() => {
    let live = true;
    call<PublicPlans>("getPublicPlans", {})
      .then((data) => live && setState({ data, loading: false, error: null }))
      .catch((e: Error) => live && setState({ data: null, loading: false, error: e.message }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export function planFeatures(p: PlanConfig): string[] {
  const keys: Array<keyof PlanLimits> = ["companies", "establishments", "users"];
  return [...keys.map((k) => limitText(k, p[k])), p.states === null ? "Law lists for every state we cover" : `Central laws and ${p.states === 1 ? "one state's" : `${p.states} states'`} law list`];
}
