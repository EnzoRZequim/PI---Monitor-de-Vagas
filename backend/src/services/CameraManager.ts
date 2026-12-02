import { listarCameras, buscarCamera, salvarCamera } from './CameraStorage';
import { MonitorSession } from './MonitorSession';
import type { MonitorResult, SessionStatus } from './MonitorSession';
import type { Camera, StatusCamera } from '../types/Camera';
import { registrarOcupacao } from './OcupacaoAtual';
import { wsClients } from '../routes/monitor';
import { WebSocket } from 'ws';

const BACKOFF_INICIAL_MS = 5000;
const BACKOFF_MAXIMO_MS = 300000;

type EstadoCamera = {
    sessao: MonitorSession | null;
    status: StatusCamera['Status'];
    ultimoErro?: string;
    ultimaAnalise?: string;
    backoffMs: number;
    reconectando: boolean;
    mapaID: string;
};

const estados = new Map<string, EstadoCamera>();

function enviarParaClientes(sessionId: string, payload: string): void {
    const clientes = wsClients.get(sessionId);
    if (!clientes) return;
    clientes.forEach((ws) => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(payload);
        }
    });
}

function statusParaSessao(status: SessionStatus): StatusCamera['Status'] {
    if (status === 'ERROR') return 'ERRO';
    if (status === 'OBSERVING' || status === 'ANALYZING' || status === 'WAITING') return 'RODANDO';
    if (status === 'IDLE') return 'CONECTANDO';
    return 'PARADA';
}

export function existeCameraAtivaNoMapa(mapaID: string, cameraID: string): boolean {
    for (const [ID, estado] of estados) {
        if (ID === cameraID) continue;
        if (estado.mapaID === mapaID && (estado.status === 'RODANDO' || estado.status === 'CONECTANDO')) {
            return true;
        }
    }
    return false;
}

async function iniciarCamera(camera: Camera): Promise<void> {
    const estado = estados.get(camera.ID) ?? {
        sessao: null,
        status: 'PARADA' as StatusCamera['Status'],
        backoffMs: BACKOFF_INICIAL_MS,
        reconectando: false,
        mapaID: camera.MapaID,
    };

    if (estado.sessao) {
        estado.sessao.stop();
        estado.sessao = null;
    }

    estado.status = 'CONECTANDO';
    estado.mapaID = camera.MapaID;
    estados.set(camera.ID, estado);

    const config = {
        sessionId: camera.ID,
        mapaId: camera.MapaID,
        videoPath: '',
        videoUrl: camera.URL,
        useMask: camera.UsarMascara,
        useMotionOptimization: camera.OtimizarMovimento,
        intervalSeconds: camera.IntervaloSegundos,
        onResult: (resultado: MonitorResult) => {
            registrarOcupacao(resultado.ocupacao);
            estado.ultimaAnalise = resultado.timestamp;
            enviarParaClientes(camera.ID, JSON.stringify({ tipo: 'resultado', dados: resultado }));
        },
        onStatus: (status: SessionStatus, info?: any) => {
            estado.status = statusParaSessao(status);
            if (status === 'ERROR') {
                estado.ultimoErro = info?.error ?? 'Erro desconhecido';
            }
            enviarParaClientes(camera.ID, JSON.stringify({ tipo: 'status', status, info }));
        },
        onError: (erro: string) => {
            estado.ultimoErro = erro;
            enviarParaClientes(camera.ID, JSON.stringify({ tipo: 'erro', mensagem: erro }));
        },
        onStreamDown: (motivo: string) => {
            agendarReconexao(camera, motivo);
        },
    };

    const sessao = new MonitorSession(config);
    estado.sessao = sessao;

    await sessao.start();
}

function agendarReconexao(camera: Camera, motivo: string): void {
    const estado = estados.get(camera.ID);
    if (!estado || estado.reconectando || !camera.Ativa) return;

    estado.reconectando = true;
    estado.status = 'RECONECTANDO';
    estado.ultimoErro = motivo;

    const atraso = estado.backoffMs;
    estado.backoffMs = Math.min(estado.backoffMs * 2, BACKOFF_MAXIMO_MS);

    setTimeout(async () => {
        estado.reconectando = false;
        // Relê a câmera salva: ela pode ter sido editada, parada ou removida enquanto esperava
        const atual = await buscarCamera(camera.ID);
        if (!atual || !atual.Ativa) return;
        void iniciarCamera(atual);
    }, atraso);
}

export async function iniciarTodasCameras(): Promise<void> {
    const cameras = await listarCameras();

    for (const resumo of cameras) {
        const camera = await buscarCamera(resumo.ID);
        if (!camera || !camera.Ativa) continue;
        void iniciarCamera(camera);
    }
}

export async function iniciarCameraPorID(ID: string): Promise<boolean> {
    const camera = await buscarCamera(ID);
    if (!camera) return false;

    camera.Ativa = true;
    await salvarCamera(camera);
    void iniciarCamera(camera);
    return true;
}

export async function pararCameraPorID(ID: string): Promise<boolean> {
    const camera = await buscarCamera(ID);
    if (!camera) return false;

    camera.Ativa = false;
    await salvarCamera(camera);

    const estado = estados.get(ID);
    if (estado) {
        if (estado.sessao) {
            estado.sessao.stop();
            estado.sessao = null;
        }
        estado.status = 'PARADA';
        estado.reconectando = false;
    }

    return true;
}

export async function reiniciarCameraPorID(ID: string): Promise<boolean> {
    const camera = await buscarCamera(ID);
    if (!camera) return false;

    const estado = estados.get(ID);
    if (estado?.sessao) {
        estado.sessao.stop();
        estado.sessao = null;
    }

    void iniciarCamera(camera);
    return true;
}

export function statusCamera(ID: string): StatusCamera | null {
    const estado = estados.get(ID);
    if (!estado) return null;

    const status: StatusCamera = {
        ID,
        Nome: '',
        MapaID: '',
        Ativa: false,
        Status: estado.status,
    };

    if (estado.ultimoErro !== undefined) {
        status.UltimoErro = estado.ultimoErro;
    }
    if (estado.ultimaAnalise !== undefined) {
        status.UltimaAnalise = estado.ultimaAnalise;
    }

    return status;
}