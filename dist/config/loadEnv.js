"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDatabaseHostLabel = getDatabaseHostLabel;
const dotenv_1 = __importDefault(require("dotenv"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const cwd = process.cwd();
function loadEnvFile(fileName) {
    const filePath = path_1.default.resolve(cwd, fileName);
    if (!fs_1.default.existsSync(filePath))
        return;
    dotenv_1.default.config({
        path: filePath,
        override: false,
    });
}
loadEnvFile(".env.local");
loadEnvFile(".env.prod");
function getDatabaseHostLabel() {
    const url = process.env.DATABASE_URL?.trim() || "";
    if (!url)
        return "no configurada";
    const host = url.match(/@([^/:?]+)/)?.[1];
    return host || "desconocido";
}
//# sourceMappingURL=loadEnv.js.map