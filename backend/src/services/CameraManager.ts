
import {
    listarCameras,
    buscarCamera,
    salvarCamera
} from "./CameraStorage";

import { MonitorSession } from "./MonitorSession";

import type {
    MonitorResult,
    SessionStatus
} from "./MonitorSession";

import type {
    Camera,
    StatusCamera
} from "../types/Camera";

import { registrarOcupacao } from "./OcupacaoAtual";
import { wsClients } from "../routes/monitor";
import { WebSocket } from "ws";

const BACKOFF_INICIAL_MS = 5000;
const BACKOFF_MAXIMO_MS = 300000;

type EstadoCamera = {
    sessao: MonitorSession | null;
    status: StatusCamera["Status"];
    ultimoErro?: string;
    ultimaAnalise?: string;
    backoffMs: number;
    reconectando: boolean;
    mapaID: string;
    timerReconexao: NodeJS.Timeout | null;
    geracao: number;
};

const estados = new Map<string, EstadoCamera>();

function enviarParaClientes(
    sessionId: string,
    payload: string
): void {
    const clientes = wsClients.get(sessionId);

    if (!clientes) return;

    clientes.forEach(ws => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(payload);
        }
    });
}

function statusParaSessao(
    status: SessionStatus
): StatusCamera["Status"] {
    if (status === "ERROR") return "ERRO";

    if (
        status === "OBSERVING" ||
        status === "ANALYZING" ||
        status === "WAITING"
    ) {
        return "RODANDO";
    }

    if (status === "IDLE") return "CONECTANDO";

    return "PARADA";
}

function cancelarReconexao(
    estado: EstadoCamera
): void {
    if (estado.timerReconexao) {
        clearTimeout(estado.timerReconexao);
        estado.timerReconexao = null;
    }

    estado.reconectando = false;
}

function encerrarSessao(
    estado: EstadoCamera
): void {
    estado.geracao++;

    cancelarReconexao(estado);

    const sessao = estado.sessao;

    estado.sessao = null;

    if (sessao) {
        sessao.stop();
    }
}

export function existeCameraAtivaNoMapa(
    mapaID: string,
    cameraID: string
): boolean {
    for (const [ID, estado] of estados) {
        if (ID === cameraID) continue;

        if (
            estado.mapaID === mapaID &&
            (
                estado.status === "RODANDO" ||
                estado.status === "CONECTANDO" ||
                estado.status === "RECONECTANDO"
            )
        ) {
            return true;
        }
    }

    return false;
}

async function iniciarCamera(
    camera: Camera,
    reiniciarBackoff = true
): Promise<void> {
    if (!camera.Ativa) return;

    const estado: EstadoCamera =
        estados.get(camera.ID) ?? {
            sessao: null,
            status: "PARADA",
            backoffMs: BACKOFF_INICIAL_MS,
            reconectando: false,
            mapaID: camera.MapaID,
            timerReconexao: null,
            geracao: 0
        };

    encerrarSessao(estado);

    if (reiniciarBackoff) {
        estado.backoffMs = BACKOFF_INICIAL_MS;
    }

    estado.status = "CONECTANDO";
    estado.mapaID = camera.MapaID;

    delete estado.ultimoErro;
    delete estado.ultimaAnalise;

    estados.set(camera.ID, estado);

    const geracao = estado.geracao;

    function sessaoVigente(): boolean {
        return (
            estados.get(camera.ID) === estado &&
            estado.geracao === geracao
        );
    }

    const config = {
        sessionId: camera.ID,
        mapaId: camera.MapaID,
        videoPath: "",
        videoUrl: camera.URL,
        useMask: camera.UsarMascara,
        useMotionOptimization:
            camera.OtimizarMovimento,
        intervalSeconds:
            camera.IntervaloSegundos,

        onResult: (resultado: MonitorResult) => {
            if (!sessaoVigente()) return;

            registrarOcupacao(resultado.ocupacao);

            estado.ultimaAnalise =
                resultado.timestamp;

            estado.backoffMs =
                BACKOFF_INICIAL_MS;

            delete estado.ultimoErro;

            enviarParaClientes(
                camera.ID,
                JSON.stringify({
                    tipo: "resultado",
                    dados: resultado
                })
            );
        },

        onStatus: (
            status: SessionStatus,
            info?: any
        ) => {
            if (!sessaoVigente()) return;

            if (!estado.reconectando) {
                estado.status =
                    statusParaSessao(status);
            }

            if (status === "ERROR") {
                estado.ultimoErro =
                    info?.error ??
                    "Erro desconhecido";
            }

            enviarParaClientes(
                camera.ID,
                JSON.stringify({
                    tipo: "status",
                    status,
                    info
                })
            );
        },

        onError: (erro: string) => {
            if (!sessaoVigente()) return;

            estado.ultimoErro = erro;

            enviarParaClientes(
                camera.ID,
                JSON.stringify({
                    tipo: "erro",
                    mensagem: erro
                })
            );
        },

        onStreamDown: (motivo: string) => {
            if (!sessaoVigente()) return;

            agendarReconexao(
                camera.ID,
                motivo
            );
        }
    };

    const sessao = new MonitorSession(config);

    estado.sessao = sessao;

    try {
        await sessao.start();

        if (!sessaoVigente()) {
            sessao.stop();
            return;
        }

        if (statusCamera(camera.ID)?.Status === "ERRO") {
    agendarReconexao(
        camera.ID,
        estado.ultimoErro ??
        "Falha ao iniciar monitoramento."
    );
}

    } catch {
        if (!sessaoVigente()) return;

        agendarReconexao(
            camera.ID,
            "Falha ao iniciar monitoramento."
        );
    }
}

function agendarReconexao(
    ID: string,
    motivo: string
): void {
    const estado = estados.get(ID);

    if (!estado || estado.reconectando) {
        return;
    }

    encerrarSessao(estado);

    estado.reconectando = true;
    estado.status = "RECONECTANDO";
    estado.ultimoErro = motivo;

    const geracao = estado.geracao;
    const atraso = estado.backoffMs;

    estado.backoffMs = Math.min(
        estado.backoffMs * 2,
        BACKOFF_MAXIMO_MS
    );

    estado.timerReconexao = setTimeout(
        async () => {
            estado.timerReconexao = null;

            if (
                estados.get(ID) !== estado ||
                estado.geracao !== geracao
            ) {
                return;
            }

            estado.reconectando = false;

            try {
                const atual = await buscarCamera(ID);

                if (
                    estados.get(ID) !== estado ||
                    estado.geracao !== geracao
                ) {
                    return;
                }

                if (!atual || !atual.Ativa) {
                    estado.status = "PARADA";
                    return;
                }

                await iniciarCamera(
                    atual,
                    false
                );

            } catch {
                if (
                    estados.get(ID) === estado &&
                    estado.geracao === geracao
                ) {
                    agendarReconexao(
                        ID,
                        "Falha ao reconectar câmera."
                    );
                }
            }
        },
        atraso
    );
}

export async function iniciarTodasCameras():
    Promise<void> {

    const cameras = await listarCameras();

    for (const resumo of cameras) {
        const camera = await buscarCamera(
            resumo.ID
        );

        if (!camera || !camera.Ativa) {
            continue;
        }

        void iniciarCamera(camera);
    }
}

export async function iniciarCameraPorID(
    ID: string
): Promise<boolean> {
    const camera = await buscarCamera(ID);

    if (!camera) return false;

    camera.Ativa = true;

    await salvarCamera(camera);

    void iniciarCamera(camera);

    return true;
}

export async function pararCameraPorID(
    ID: string
): Promise<boolean> {
    const camera = await buscarCamera(ID);

    if (!camera) return false;

    camera.Ativa = false;

    await salvarCamera(camera);

    const estado = estados.get(ID);

    if (estado) {
        encerrarSessao(estado);

        estado.status = "PARADA";

        estado.backoffMs =
            BACKOFF_INICIAL_MS;

        delete estado.ultimoErro;
    }

    enviarParaClientes(
        ID,
        JSON.stringify({
            tipo: "status",
            status: "STOPPED",
            info: {
                message: "Monitoramento parado."
            }
        })
    );

    return true;
}

export async function reiniciarCameraPorID(
    ID: string
): Promise<boolean> {
    return iniciarCameraPorID(ID);
}

export function limparEstadoCamera(
    ID: string
): void {
    const estado = estados.get(ID);

    if (!estado) return;

    encerrarSessao(estado);

    estados.delete(ID);
}

export function statusCamera(
    ID: string
): StatusCamera | null {
    const estado = estados.get(ID);

    if (!estado) return null;

    const status: StatusCamera = {
        ID,
        Nome: "",
        MapaID: estado.mapaID,
        Ativa: false,
        Status: estado.status
    };

    if (estado.ultimoErro !== undefined) {
        status.UltimoErro =
            estado.ultimoErro;
    }

    if (estado.ultimaAnalise !== undefined) {
        status.UltimaAnalise =
            estado.ultimaAnalise;
    }

    return status;
}
