import { prisma } from "../db/prismaClient";

export type DicotechBranchMapping = { id: number; name: string };

const DICOTECH_BRANCH_NAMES_BY_ENV: Record<string, string[]> = {
  local: ["Arboledas", "dicoags2", "gdl"],
  prod: ["santafe", "leon2"],
};

const DICOTECH_EXTERNAL_STORE_BY_NAME: Record<string, number> = {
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
