
import {
    readdirSync,
    readFileSync
} from "node:fs";

import path from "node:path";
import { z } from "zod";

import { CAMERAS_DIR } from "../config/paths";
import { abrirBanco } from "./BancoDados";

const ID_MIGRACAO = "cameras-json-para-sqlite-v1";

const formatoID = /^[a-zA-Z0-9-]+$/;

const esquemaCameraLegada = z.object({
    ID: z.string().regex(formatoID),
    Nome: z.string().trim().min(1),
    MapaID: z.string().regex(formatoID),

    URL: z.string().url().refine(valor => {
        try {
            const protocolo = new URL(valor).protocol;

            return [
                "http:",
                "https:",
                "rtsp:"
            ].includes(protocolo);
        } catch {
            return false;
        }
    }),

    IntervaloSegundos: z.number().int().min(1).max(60),
    UsarMascara: z.boolean(),
    OtimizarMovimento: z.boolean(),
    Ativa: z.boolean()
});

export interface ResultadoMigracaoCameras {
    jaExecutada: boolean;
    arquivosEncontrados: number;
    importadas: number;
    existentes: number;
}

export function migrarCamerasJSON():
    ResultadoMigracaoCameras {

    const banco = abrirBanco();

    const resultado: ResultadoMigracaoCameras = {
        jaExecutada: false,
        arquivosEncontrados: 0,
        importadas: 0,
        existentes: 0
    };

    banco.exec("BEGIN IMMEDIATE");

    try {
        const migracaoExistente = banco.prepare(`
            SELECT id
            FROM migracoes
            WHERE id = ?
        `).get(ID_MIGRACAO);

        if (migracaoExistente) {
            resultado.jaExecutada = true;

            banco.exec("COMMIT");

            return resultado;
        }

        let arquivos: string[];

        try {
            arquivos = readdirSync(
                CAMERAS_DIR,
                { withFileTypes: true }
            )
                .filter(arquivo =>
                    arquivo.isFile() &&
                    arquivo.name.endsWith(".json")
                )
                .map(arquivo => arquivo.name)
                .sort();

        } catch (erro) {
            if (
                (erro as NodeJS.ErrnoException).code
                === "ENOENT"
            ) {
                arquivos = [];
            } else {
                throw erro;
            }
        }

        resultado.arquivosEncontrados =
            arquivos.length;

        const inserir = banco.prepare(`
            INSERT INTO cameras (
                id,
                bloco_id,
                nome,
                mapa_id,
                url,
                intervalo_segundos,
                usar_mascara,
                otimizar_movimento,
                ativa
            )
            VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO NOTHING
        `);

        for (const arquivo of arquivos) {
            const caminho = path.join(
                CAMERAS_DIR,
                arquivo
            );

            let dados: unknown;

            try {
                const conteudo = readFileSync(
                    caminho,
                    "utf-8"
                ).replace(/^\uFEFF/, "");

                dados = JSON.parse(conteudo);

            } catch {
                throw new Error(
                    `Falha ao ler camera legada: ${arquivo}`
                );
            }

            const validacao =
                esquemaCameraLegada.safeParse(dados);

            if (!validacao.success) {
                throw new Error(
                    `Configuracao invalida: ${arquivo}`
                );
            }

            const camera = validacao.data;

            if (arquivo !== `${camera.ID}.json`) {
                throw new Error(
                    `ID incompativel com o arquivo: ${arquivo}`
                );
            }

            const insercao = inserir.run(
                camera.ID,
                camera.Nome,
                camera.MapaID,
                camera.URL,
                camera.IntervaloSegundos,
                Number(camera.UsarMascara),
                Number(camera.OtimizarMovimento),
                Number(camera.Ativa)
            );

            if (insercao.changes === 1) {
                resultado.importadas++;
            } else {
                resultado.existentes++;
            }
        }

        banco.prepare(`
            INSERT INTO migracoes (id)
            VALUES (?)
        `).run(ID_MIGRACAO);

        banco.exec("COMMIT");

        return resultado;

    } catch (erro) {
        banco.exec("ROLLBACK");

        throw erro;
    }
}
