import { prisma } from "../db/prismaClient";

export type DicotechBranchMapping = { id: number; name: string };

const DICOTECH_BRANCH_NAMES_BY_ENV: Record<string, string[]> = {
  local: ["Arboledas", "dicoags2", "gdl"],
  prod: ["santafe", "leon2"],
};

export const DICOTECH_EXTERNAL_STORE_BY_NAME: Record<string, number> = {
  Arboledas: 4,
  dicotech: 1,
  Zacatecas: 3,
  gdl: 16,
  dicoags2: 26,
  leon: 7,
  leon2: 30,
  talentland: 22,
  pn: 35,
  santafe: 34,
};

const FALLBACK_BRANCHES: DicotechBranchMapping[] =
  process.env.NODE_ENV === "local"
    ? [
        { id: 4, name: "Arboledas" },
        { id: 26, name: "dicoags2" },
        { id: 16, name: "gdl" },
      ]
    : [
        { id: 34, name: "santafe" },
        { id: 30, name: "leon2" },
      ];

let cachedDicotechBranches: DicotechBranchMapping[] = FALLBACK_BRANCHES;

export async function loadDicotechBranchesFromDb() {
  try {
    const envKey = process.env.NODE_ENV === "local" ? "local" : "prod";
    const allowedNames = DICOTECH_BRANCH_NAMES_BY_ENV[envKey] ?? [];
    const branches = await prisma.branches.findMany({
      where: { providerId: 3 },
    });

    const mapped = branches
      .filter((branch) => allowedNames.includes(branch.name || ""))
      .map((branch) => ({
        id: branch.name ? DICOTECH_EXTERNAL_STORE_BY_NAME[branch.name] : null,
        name: branch.name || "",
      }))
      .filter((branch): branch is DicotechBranchMapping => branch.id != null);

    if (mapped.length > 0) {
      cachedDicotechBranches = mapped;
    }
  } catch (error) {
    console.warn("Sucursales Dicotech: usando fallback en memoria");
  }
}

export function getDicotechBranches(): DicotechBranchMapping[] {
  return cachedDicotechBranches;
}

/** Resuelve el store de Zegucom (get-product / create-purchase) desde sucursal interna. */
export async function resolveDicotechZegucomStoreId(
  internalStoreId?: number | string | bigint | null,
): Promise<number | null> {
  if (internalStoreId == null || internalStoreId === "") {
    return null;
  }

  const numericId = Number(internalStoreId);
  if (!Number.isFinite(numericId)) {
    return null;
  }

  const byExternal = getDicotechBranches().find((b) => b.id === numericId);
  if (byExternal) {
    return byExternal.id;
  }

  try {
    const branch = await prisma.branches.findFirst({
      where: {
        providerId: 3,
        idBranche: numericId,
      },
      select: { name: true },
    });

    if (branch?.name) {
      const mapped = DICOTECH_EXTERNAL_STORE_BY_NAME[branch.name];
      if (mapped != null) {
        return mapped;
      }
    }
  } catch {
    // fallback abajo
  }

  return null;
}
