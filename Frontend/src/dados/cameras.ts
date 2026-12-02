import { requisitar, urlWebSocketMonitor } from '@/dados/api';

// Câmeras cadastradas no backend (rotas /cameras). Mesmos campos de backend/src/types/Camera.ts.
export type Camera = {
  ID: string;
  Nome: string;
  MapaID: string;
  // http://, https:// ou rtsp://
  URL: string;
  // De 1 a 60 segundos entre análises
  IntervaloSegundos: number;
  UsarMascara: boolean;
  OtimizarMovimento: boolean;
  // Vontade de quem cadastrou: o backend religa as câmeras ativas quando reinicia
  Ativa: boolean;
};

export type StatusCamera = 'PARADA' | 'CONECTANDO' | 'RODANDO' | 'RECONECTANDO' | 'ERRO';

export type CameraComStatus = Camera & {
  Status: StatusCamera;
  UltimoErro?: string;
  // Hora da última análise da IA (ISO)
  UltimaAnalise?: string;
};

export const INTERVALO_MINIMO = 1;
export const INTERVALO_MAXIMO = 60;
export const INTERVALO_PADRAO = 5;

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const caminho = (id: string, acao = '') => `/cameras/${encodeURIComponent(id)}${acao}`;

export const listarCameras = () => requisitar<CameraComStatus[]>('/cameras');

export const criarCamera = (camera: Camera) =>
  requisitar<Camera>('/cameras', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(camera) });

// Atualiza só os campos enviados. Mudar a URL ou as opções de uma câmera que já roda só vale depois de reiniciá-la.
export const atualizarCamera = (id: string, campos: Partial<Omit<Camera, 'ID'>>) =>
  requisitar<Camera>(caminho(id), { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(campos) });

export const removerCamera = (id: string) => requisitar<void>(caminho(id), { method: 'DELETE' });

export const iniciarCamera = (id: string) => requisitar<void>(caminho(id, '/iniciar'), { method: 'POST' });
export const pararCamera = (id: string) => requisitar<void>(caminho(id, '/parar'), { method: 'POST' });
export const reiniciarCamera = (id: string) => requisitar<void>(caminho(id, '/reiniciar'), { method: 'POST' });

// O WebSocket de uma câmera usa o ID dela no lugar do sessionId (mesmas mensagens do monitor de vídeo)
export const urlWebSocketCamera = (id: string) => urlWebSocketMonitor(id);

export const NOME_STATUS_CAMERA: Record<StatusCamera, string> = {
  PARADA: 'Parada',
  CONECTANDO: 'Conectando…',
  RODANDO: 'Ao vivo',
  RECONECTANDO: 'Reconectando…',
  ERRO: 'Erro',
};

// A câmera está funcionando ou tentando funcionar (e, portanto, ocupando o mapa dela)
export const emUso = (camera: CameraComStatus) =>
  camera.Ativa || camera.Status === 'RODANDO' || camera.Status === 'CONECTANDO' || camera.Status === 'RECONECTANDO';

// O backend não impede duas câmeras ativas no mesmo mapa, e as duas gravariam a ocupação uma por cima
// da outra. Por isso o app barra: devolve a outra câmera que já usa o mapa, se houver.
export function cameraDoMesmoMapa(cameras: readonly CameraComStatus[], mapaId: string, ignorarId?: string) {
  return cameras.find((camera) => camera.ID !== ignorarId && camera.MapaID === mapaId && emUso(camera));
}

export const AVISO_MAPA_EM_USO = 'Já existe uma câmera ativa neste mapa. Pare a outra antes.';

// ===== Textos das mensagens do backend =====

// O backend manda o motivo da queda em texto técnico. Traduz os mais comuns; `grave` é falso quando é
// só a fonte parando (o backend reconecta sozinho) e verdadeiro quando algo precisa de atenção.
export function descreverErroDaCamera(erro: string): { texto: string; grave: boolean } {
  if (/captura encerrada/i.test(erro)) return { texto: 'O vídeo terminou. A câmera vai reconectar sozinha.', grave: false };
  if (/sem frames novos/i.test(erro)) return { texto: 'A câmera parou de enviar imagens. Vai tentar reconectar.', grave: false };
  if (/ffmpeg|cannot determine format|conversion failed/i.test(erro)) {
    return { texto: 'Não foi possível ler o vídeo. Confira se a URL está certa e no ar.', grave: true };
  }
  return { texto: erro, grave: true };
}

// URL que aponta para um arquivo (e não para uma câmera ao vivo): ele tem fim
export const ehArquivoDeVideo = (url: string) => /\.(mp4|mkv|avi|mov|webm)(\?|$)/i.test(url);

export const AVISO_ARQUIVO_DE_VIDEO =
  'É um arquivo de vídeo: quando acaba, a câmera reconecta e repete. Uma câmera de verdade (RTSP) não para.';
