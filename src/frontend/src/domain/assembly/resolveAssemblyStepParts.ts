import type { AssemblyStep, Part, PartInstance } from "../../types/api";

export type AssemblyStepPartEntry = {
  key: string;
  label: string;
  dimensions: Part["dimensions"] | null;
  selectPartId: string | null;
  highlightMeshIds: string[];
};

type LocatedPartInstance = {
  part: Part;
  instance: PartInstance;
};

type AssemblyPartLookupMaps = {
  partById: Map<string, Part>;
  partByNumericId: Map<number, Part>;
  partByName: Map<string, Part>;
  instanceById: Map<string, LocatedPartInstance>;
  instanceByNumericId: Map<number, LocatedPartInstance>;
  instanceByName: Map<string, LocatedPartInstance>;
};

function buildAssemblyPartLookupMaps(parts: Part[]): AssemblyPartLookupMaps {
  const partById = new Map<string, Part>();
  const partByNumericId = new Map<number, Part>();
  const partByName = new Map<string, Part>();
  const instanceById = new Map<string, LocatedPartInstance>();
  const instanceByNumericId = new Map<number, LocatedPartInstance>();
  const instanceByName = new Map<string, LocatedPartInstance>();

  for (const part of parts) {
    partById.set(part.partId, part);
    if (part.numericId !== undefined) {
      partByNumericId.set(part.numericId, part);
    }
    if (!partByName.has(part.name)) {
      partByName.set(part.name, part);
    }

    for (const instance of part.instances ?? []) {
      const locatedInstance = { part, instance };
      instanceById.set(instance.instanceId, locatedInstance);
      if (instance.numericId !== undefined) {
        instanceByNumericId.set(instance.numericId, locatedInstance);
      }
      if (!instanceByName.has(instance.name)) {
        instanceByName.set(instance.name, locatedInstance);
      }
    }
  }

  return {
    partById,
    partByNumericId,
    partByName,
    instanceById,
    instanceByNumericId,
    instanceByName,
  };
}

function toNumericReference(value: string) {
  if (!/^-?\d+$/.test(value.trim())) {
    return null;
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function resolveReference(
  reference: string,
  lookupMaps: AssemblyPartLookupMaps,
): AssemblyStepPartEntry | null {
  const directInstance = lookupMaps.instanceById.get(reference);
  if (directInstance) {
    return {
      key: `instance:${directInstance.instance.instanceId}`,
      label: directInstance.instance.name,
      dimensions: directInstance.instance.dimensions,
      selectPartId: directInstance.part.partId,
      highlightMeshIds: directInstance.instance.meshIds,
    };
  }

  const numericReference = toNumericReference(reference);
  if (numericReference !== null) {
    const numericInstance = lookupMaps.instanceByNumericId.get(numericReference);
    if (numericInstance) {
      return {
        key: `instance:${numericInstance.instance.instanceId}`,
        label: numericInstance.instance.name,
        dimensions: numericInstance.instance.dimensions,
        selectPartId: numericInstance.part.partId,
        highlightMeshIds: numericInstance.instance.meshIds,
      };
    }
  }

  const directPart = lookupMaps.partById.get(reference);
  if (directPart) {
    return {
      key: `part:${directPart.partId}`,
      label: directPart.name,
      dimensions: directPart.dimensions,
      selectPartId: directPart.partId,
      highlightMeshIds: directPart.meshIds,
    };
  }

  const namedInstance = lookupMaps.instanceByName.get(reference);
  if (namedInstance) {
    return {
      key: `instance:${namedInstance.instance.instanceId}`,
      label: namedInstance.instance.name,
      dimensions: namedInstance.instance.dimensions,
      selectPartId: namedInstance.part.partId,
      highlightMeshIds: namedInstance.instance.meshIds,
    };
  }

  const namedPart = lookupMaps.partByName.get(reference);
  if (namedPart) {
    return {
      key: `part:${namedPart.partId}`,
      label: namedPart.name,
      dimensions: namedPart.dimensions,
      selectPartId: namedPart.partId,
      highlightMeshIds: namedPart.meshIds,
    };
  }

  if (numericReference !== null) {
    const numericPart = lookupMaps.partByNumericId.get(numericReference);
    if (numericPart) {
      return {
        key: `part:${numericPart.partId}`,
        label: numericPart.name,
        dimensions: numericPart.dimensions,
        selectPartId: numericPart.partId,
        highlightMeshIds: numericPart.meshIds,
      };
    }
  }

  return null;
}

export function resolveAssemblyStepPartEntries(
  step: AssemblyStep,
  parts: Part[],
): AssemblyStepPartEntry[] {
  const lookupMaps = buildAssemblyPartLookupMaps(parts);
  const preferredReferences =
    step.involvedPartInstances && step.involvedPartInstances.length > 0
      ? step.involvedPartInstances
      : step.involvedParts;

  if (preferredReferences.length === 0 && (step.partsAdded?.length ?? 0) === 0) {
    return [];
  }

  return preferredReferences.length > 0
    ? preferredReferences.map((reference, index) => {
        const resolved = resolveReference(reference, lookupMaps);
        const fallbackLabel = step.partsAdded?.[index] ?? reference;

        return {
          key: resolved?.key ?? `fallback:${step.stepNumber}:${index}`,
          label: step.partsAdded?.[index] ?? resolved?.label ?? fallbackLabel,
          dimensions: resolved?.dimensions ?? null,
          selectPartId: resolved?.selectPartId ?? null,
          highlightMeshIds: resolved?.highlightMeshIds ?? [],
        };
      })
    : (step.partsAdded ?? []).map((label, index) => ({
        key: `label:${step.stepNumber}:${index}`,
        label,
        dimensions: null,
        selectPartId: null,
        highlightMeshIds: [],
      }));
}
