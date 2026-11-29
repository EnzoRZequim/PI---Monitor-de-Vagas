import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { CAMERAS_DIR } from "../config/paths";
import type { Camera } from "../types/Camera";


const formatoID = /^[a-zA-Z0-9-]+$/;


export type ResumoCamera = {
    ID: string;
    Nome: string;
    MapaID: string;
    Ativa: boolean;
};


function caminhoCamera(ID: string): string {
    if (!formatoID.test(ID)) throw new Error("ID da câmera inválido.");
    return path.join(CAMERAS_DIR, `${ID}.json`);
}


export async function buscarCamera(ID: string): Promise<Camera | null> {
    const caminho = caminhoCamera(ID);


    try {
        const conteudo = await readFile(caminho, "utf-8");
        return JSON.parse(conteudo) as Camera;
    } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw erro;
    }
}


export async function listarCameras(): Promise<ResumoCamera[]> {
    let arquivos: string[];


    try {
        arquivos = await readdir(CAMERAS_DIR);
    } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw erro;
    }


    const resumos: ResumoCamera[] = [];


    for (const arquivo of arquivos) {
        if (!arquivo.endsWith(".json")) continue;


        const ID = arquivo.slice(0, -".json".length);
        if (!formatoID.test(ID)) continue;


        const camera = await buscarCamera(ID).catch(() => null);
        if (!camera) continue;


        resumos.push({
            ID: camera.ID,
            Nome: camera.Nome,
            MapaID: camera.MapaID,
            Ativa: camera.Ativa
        });
    }


    return resumos.sort((a, b) => a.Nome.localeCompare(b.Nome));
}


export async function criarCamera(camera: Camera): Promise<boolean> {
    const caminho = caminhoCamera(camera.ID);
    await mkdir(CAMERAS_DIR, { recursive: true });


    try {
        await writeFile(caminho, JSON.stringify(camera, null, 2), { encoding: "utf-8", flag: "wx" });
        return true;
    } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw erro;
    }
}


export async function salvarCamera(camera: Camera): Promise<void> {
    const caminho = caminhoCamera(camera.ID);
    await mkdir(CAMERAS_DIR, { recursive: true });


    const temporario = path.join(CAMERAS_DIR, `${camera.ID}.${process.pid}.${Date.now()}.tmp`);


    try {
        await writeFile(temporario, JSON.stringify(camera, null, 2), "utf-8");
        await rename(temporario, caminho);
    } catch (erro) {
        await unlink(temporario).catch(() => { });
        throw erro;
    }
}


export async function removerCamera(ID: string): Promise<boolean> {
    const caminho = caminhoCamera(ID);


    try {
        await unlink(caminho);
        return true;
    } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw erro;
    }
}