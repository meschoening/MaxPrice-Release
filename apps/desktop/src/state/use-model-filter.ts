import { useMemo } from "react";
import { modelFamilyNamed, type Provider } from "@maxprice/shared";
import { useFilters } from "./filters";
import { useSettings } from "./use-settings";

// The Models filter as every report sends it and the chips count it (#801):
// the persisted selection less each family whose Provider is not tracked, as
// the machine filter sends nothing while its axis is gated off. The selection
// itself is kept, so tracking ChatGPT again restores its families; meanwhile
// a ChatGPT family the column no longer offers never empties every report.
// A value that names no family is kept, as before.
export function trackedModels(models: readonly string[], providers: readonly Provider[]): string[] {
  return models.filter((value) => {
    const named = modelFamilyNamed(value);
    return named === null || providers.includes(named.provider);
  });
}

// Until settings answer, the selection as persisted: nothing is dropped and
// sent again a moment later.
export function useModelFilter(): string[] {
  const models = useFilters((s) => s.models);
  const { data: settings } = useSettings();
  const providers = settings?.trackedProviders;
  return useMemo(
    () => (providers === undefined ? models : trackedModels(models, providers)),
    [models, providers],
  );
}
