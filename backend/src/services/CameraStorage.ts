
import { abrirBanco } from "./BancoDados";
import type { Camera } from "../types/Camera";

const formatoID = /^[a-zA-Z0-9-]+$/;

export type ResumoCamera = {
    ID: string;
    Nome: string;
    MapaID: string;
    BlocoID?: string | null;
    Ativa: boolean;
};

type RegistroCamera = {
    id: string;
    bloco_id: string | null;
    nome: string;
    mapa_id: string;
    url: string;
    intervalo_segundos: number;
    usar_mascara: number;
    otimizar_movimento: number;
    ativa: number;
};

const campos = `
    id,
    bloco_id,
    nome,
    mapa_id,
    url,
    intervalo_segundos,
    usar_mascara,
    otimizar_movimento,
    ativa
`;

function validarID(ID: string): void {
    if (!formatoID.test(ID)) {
        throw new Error("ID da câmera inválido.");
    }
}

function converterCamera(
    registro: RegistroCamera
): Camera {
    return {
        ID: registro.id,
        Nome: registro.nome,
        MapaID: registro.mapa_id,
        BlocoID: registro.bloco_id,
        URL: registro.url,
        IntervaloSegundos: registro.intervalo_segundos,
        UsarMascara: registro.usar_mascara === 1,
        OtimizarMovimento:
            registro.otimizar_movimento === 1,
        Ativa: registro.ativa === 1
    };
}

function converterResumo(
    registro: RegistroCamera
): ResumoCamera {
    return {
        ID: registro.id,
        Nome: registro.nome,
        MapaID: registro.mapa_id,
        BlocoID: registro.bloco_id,
        Ativa: registro.ativa === 1
    };
}

function validarConfiguracao(camera: Camera): void {
    validarID(camera.ID);

    if (!camera.Nome.trim()) {
        throw new Error("Nome da câmera obrigatório.");
    }

    if (!formatoID.test(camera.MapaID)) {
        throw new Error("ID do mapa inválido.");
    }

    if (
        !Number.isInteger(camera.IntervaloSegundos) ||
        camera.IntervaloSegundos < 1 ||
        camera.IntervaloSegundos > 60
    ) {
        throw new Error(
            "Intervalo de análise inválido."
        );
    }

    if (
        typeof camera.UsarMascara !== "boolean" ||
        typeof camera.OtimizarMovimento !== "boolean" ||
        typeof camera.Ativa !== "boolean"
    ) {
        throw new Error(
            "Configuração booleana inválida."
        );
    }

    let endereco: URL;

    try {
        endereco = new URL(camera.URL);
    } catch {
        throw new Error("URL da câmera inválida.");
    }

    if (
        !["http:", "https:", "rtsp:"].includes(
            endereco.protocol
        )
    ) {
        throw new Error(
            "Protocolo de vídeo inválido."
        );
    }

    if (camera.BlocoID != null) {
        const bloco = abrirBanco().prepare(`
            SELECT id, mapa_id
            FROM blocos
            WHERE id = ?
        `).get(camera.BlocoID);

        if (!bloco) {
            throw new Error("Bloco não encontrado.");
        }

        if (bloco.mapa_id !== camera.MapaID) {
            throw new Error(
                "O mapa da câmera deve corresponder ao mapa do bloco."
            );
        }
    }
}

export async function buscarCamera(
    ID: string
): Promise<Camera | null> {
    validarID(ID);

    const registro = abrirBanco().prepare(`
        SELECT ${campos}
        FROM cameras
        WHERE id = ?
    `).get(ID) as RegistroCamera | undefined;

    return registro
        ? converterCamera(registro)
        : null;
}

export async function listarCameras():
    Promise<ResumoCamera[]> {

    const registros = abrirBanco().prepare(`
        SELECT ${campos}
        FROM cameras
    `).all() as RegistroCamera[];

    return registros
        .map(converterResumo)
        .sort((a, b) =>
            a.Nome.localeCompare(b.Nome)
        );
}

export async function criarCamera(
    camera: Camera
): Promise<boolean> {
    validarConfiguracao(camera);

    const resultado = abrirBanco().prepare(`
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
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
    `).run(
        camera.ID,
        camera.BlocoID ?? null,
        camera.Nome,
        camera.MapaID,
        camera.URL,
        camera.IntervaloSegundos,
        Number(camera.UsarMascara),
        Number(camera.OtimizarMovimento),
        Number(camera.Ativa)
    );

    return resultado.changes === 1;
}

export async function salvarCamera(
    camera: Camera
): Promise<void> {
    validarID(camera.ID);

    const banco = abrirBanco();

    const existente = banco.prepare(`
        SELECT bloco_id
        FROM cameras
        WHERE id = ?
    `).get(camera.ID) as
        | { bloco_id: string | null }
        | undefined;

    if (!existente) {
        throw new Error("Câmera não encontrada.");
    }

    const blocoId = camera.BlocoID === undefined
        ? existente.bloco_id
        : camera.BlocoID;

    const atualizada: Camera = {
        ...camera,
        BlocoID: blocoId
    };

    validarConfiguracao(atualizada);

    const resultado = banco.prepare(`
        UPDATE cameras
        SET bloco_id = ?,
            nome = ?,
            mapa_id = ?,
            url = ?,
            intervalo_segundos = ?,
            usar_mascara = ?,
            otimizar_movimento = ?,
            ativa = ?
        WHERE id = ?
    `).run(
        blocoId,
        atualizada.Nome,
        atualizada.MapaID,
        atualizada.URL,
        atualizada.IntervaloSegundos,
        Number(atualizada.UsarMascara),
        Number(atualizada.OtimizarMovimento),
        Number(atualizada.Ativa),
        atualizada.ID
    );

    if (resultado.changes === 0) {
        throw new Error("Câmera não encontrada.");
    }
}

export async function removerCamera(
    ID: string
): Promise<boolean> {
    validarID(ID);

    const resultado = abrirBanco().prepare(`
        DELETE FROM cameras
        WHERE id = ?
    `).run(ID);

    return resultado.changes === 1;
}
