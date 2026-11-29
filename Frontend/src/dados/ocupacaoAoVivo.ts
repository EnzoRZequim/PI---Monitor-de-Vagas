import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore } from 'react';

import { buscarOcupacaoDoMapa, listarMapas, type MensagemMonitor, type OcupacaoDoBackend } from '@/dados/api';
import { urlWebSocketCamera } from '@/dados/cameras';

// Ocupação das vagas, só a real: a última análise da IA de cada mapa do backend, buscada a cada
// intervalo (GET /mapas/:ID/ocupacao) e recebida na hora pelo WebSocket da câmera. Sem análise, sem
// mapa ou sem servidor, não há número: as telas mostram o motivo (veja SEM_CAMERA e os demais).

export const SEM_CAMERA = 'Sem câmera';
export const AGUARDANDO_CAMERA = 'Aguardando câmera';
export const SEM_CONEXAO = 'Sem conexão';

// Intervalo entre as consultas ao backend
const INTERVALO_CONSULTA = 5000;
// Falhas seguidas antes de considerar o servidor fora do ar: uma só (um tempo limite, por exemplo)
// não apaga o número da tela
const FALHAS_PARA_DESCONECTAR = 2;

// Última análise de cada mapa (chave: ID do mapa)
const ocupacoes = new Map<string, OcupacaoDoBackend>();
// Vagas desenhadas em cada mapa (GET /mapas), para o total antes da primeira análise
const totaisDosMapas = new Map<string, number>();
// Mapas cuja consulta falhou seguidas vezes (servidor fora do ar)
const desconectados = new Set<string>();
const falhasSeguidas = new Map<string, number>();
const emAndamento = new Set<string>();

const ouvintes = new Set<() => void>();
let versao = 0;

function inscrever(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

function notificar() {
  versao++;
  ouvintes.forEach((ouvinte) => ouvinte());
}

function aplicarOcupacaoReal(mapaId: string, ocupacao: OcupacaoDoBackend) {
  ocupacoes.set(mapaId, ocupacao);
  desconectados.delete(mapaId);
  falhasSeguidas.delete(mapaId);
  notificar();
}

// Re-renderiza a tela quando a ocupação de qualquer mapa muda
export function useOcupacaoAoVivo() {
  return useSyncExternalStore(inscrever, () => versao);
}

// Ocupação de um bloco (ou de um conjunto de blocos). `semDados` traz o motivo quando não há número.
export type OcupacaoAtual = { vagasOcupadas: number; vagasTotais: number; semDados?: string };

// Basta o mapa do bloco e o total de vagas cadastrado (usado só quando o backend não informa)
type BlocoComMapa = { mapaId?: string; vagasTotais: number };

// Motivo de não haver número para o mapa, ou undefined se há análise
function motivoSemDados(mapaId: string | undefined) {
  if (!mapaId) return SEM_CAMERA;
  if (desconectados.has(mapaId)) return SEM_CONEXAO;
  if (!ocupacoes.has(mapaId)) return AGUARDANDO_CAMERA;
  return undefined;
}

export function ocupacaoDoBloco(bloco: BlocoComMapa): OcupacaoAtual {
  const ocupacao = bloco.mapaId ? ocupacoes.get(bloco.mapaId) : undefined;
  const vagasTotais = ocupacao?.Vagas.length ?? (bloco.mapaId ? totaisDosMapas.get(bloco.mapaId) : undefined) ?? bloco.vagasTotais;
  const semDados = motivoSemDados(bloco.mapaId);
  if (semDados || !ocupacao) return { vagasOcupadas: 0, vagasTotais, semDados: semDados ?? AGUARDANDO_CAMERA };
  return { vagasOcupadas: ocupacao.Vagas.filter((vaga) => vaga.Ocupada).length, vagasTotais };
}

// Soma dos blocos que têm análise. Se nenhum tem, devolve o motivo mais útil: falta de análise ou de
// conexão vale mais que "Sem câmera", porque indica que há câmera a esperar.
export function somarOcupacoes(blocos: readonly BlocoComMapa[]): OcupacaoAtual {
  const atuais = blocos.map(ocupacaoDoBloco);
  const comDados = atuais.filter((atual) => !atual.semDados);
  if (comDados.length === 0) {
    const motivos = atuais.map((atual) => atual.semDados);
    const semDados = [SEM_CONEXAO, AGUARDANDO_CAMERA].find((motivo) => motivos.includes(motivo)) ?? SEM_CAMERA;
    return { vagasOcupadas: 0, vagasTotais: atuais.reduce((total, atual) => total + atual.vagasTotais, 0), semDados };
  }
  return comDados.reduce(
    (total, atual) => ({
      vagasOcupadas: total.vagasOcupadas + atual.vagasOcupadas,
      vagasTotais: total.vagasTotais + atual.vagasTotais,
    }),
    { vagasOcupadas: 0, vagasTotais: 0 },
  );
}

const SEM_VAGAS: ReadonlySet<string> = new Set();

// IDs das vagas ocupadas do mapa e o motivo de não haver análise (re-renderiza a cada mudança)
export function useOcupacaoDoMapa(mapaId: string | undefined) {
  useOcupacaoAoVivo();
  const ocupacao = mapaId ? ocupacoes.get(mapaId) : undefined;
  const ocupadas = ocupacao ? new Set(ocupacao.Vagas.filter((vaga) => vaga.Ocupada).map((vaga) => vaga.ID)) : SEM_VAGAS;
  return { ocupadas, semOcupacao: motivoSemDados(mapaId) };
}

// O backend responde 404 enquanto o mapa ainda não foi analisado: não é falha de conexão
const semAnaliseAinda = (erro: unknown) => erro instanceof Error && /ainda não há análise/i.test(erro.message);

async function sincronizarMapa(mapaId: string) {
  if (emAndamento.has(mapaId)) return;
  emAndamento.add(mapaId);
  try {
    aplicarOcupacaoReal(mapaId, await buscarOcupacaoDoMapa(mapaId));
  } catch (erro) {
    if (semAnaliseAinda(erro)) {
      falhasSeguidas.delete(mapaId);
      if (desconectados.delete(mapaId)) notificar();
      return;
    }
    const falhas = (falhasSeguidas.get(mapaId) ?? 0) + 1;
    falhasSeguidas.set(mapaId, falhas);
    if (falhas >= FALHAS_PARA_DESCONECTAR && !desconectados.has(mapaId)) {
      // Servidor fora do ar: a última análise já não vale como "agora"
      desconectados.add(mapaId);
      ocupacoes.delete(mapaId);
      notificar();
    }
  } finally {
    emAndamento.delete(mapaId);
  }
}

async function sincronizarTotais() {
  try {
    const mapas = await listarMapas();
    let mudou = false;
    mapas.forEach((mapa) => {
      if (totaisDosMapas.get(mapa.ID) === mapa.QuantidadeVagas) return;
      totaisDosMapas.set(mapa.ID, mapa.QuantidadeVagas);
      mudou = true;
    });
    if (mudou) notificar();
  } catch {
    // Sem servidor: as consultas de ocupação já marcam os mapas como desconectados
  }
}

// Busca a ocupação real dos blocos com mapa, na hora e depois a cada intervalo, só enquanto a tela
// está em foco. Use nas telas que mostram a ocupação (listas, painel e mapa do bloco).
export function useOcupacaoReal(blocos: readonly { mapaId?: string }[]) {
  // A chave em texto deixa o intervalo estável mesmo se a tela montar uma lista nova a cada render
  const chave = [...new Set(blocos.map((bloco) => bloco.mapaId).filter(Boolean))].sort().join(',');
  useFocusEffect(
    useCallback(() => {
      if (!chave) return;
      const mapaIds = chave.split(',');
      const buscar = () => {
        void sincronizarTotais();
        mapaIds.forEach((mapaId) => void sincronizarMapa(mapaId));
      };
      buscar();
      const id = setInterval(buscar, INTERVALO_CONSULTA);
      return () => clearInterval(id);
    }, [chave]),
  );
}

// WebSocket da câmera que filma o mapa: cada análise chega assim que termina (mensagem "resultado").
// Só enquanto a tela está em foco; se a conexão cai, tenta de novo. Sem câmera ligada para o mapa,
// não conecta (a consulta de useOcupacaoReal continua).
const ESPERA_RECONEXAO = 3000;

export function useOcupacaoWebSocket(mapaId: string | undefined, cameraId: string | undefined) {
  useFocusEffect(
    useCallback(() => {
      if (!mapaId || !cameraId) return;
      let fechado = false;
      let ws: WebSocket | undefined;
      let espera: ReturnType<typeof setTimeout> | undefined;

      const conectar = () => {
        ws = new WebSocket(urlWebSocketCamera(cameraId));
        ws.onmessage = (evento) => {
          try {
            const mensagem = JSON.parse(String(evento.data)) as MensagemMonitor;
            if (mensagem.tipo === 'resultado' && mensagem.dados.ocupacao.MapaID === mapaId) {
              aplicarOcupacaoReal(mapaId, mensagem.dados.ocupacao);
            }
          } catch {
            // Mensagem que não é JSON: ignora
          }
        };
        ws.onclose = () => {
          if (!fechado) espera = setTimeout(conectar, ESPERA_RECONEXAO);
        };
      };

      conectar();
      return () => {
        fechado = true;
        clearTimeout(espera);
        ws?.close();
      };
    }, [mapaId, cameraId]),
  );
}
