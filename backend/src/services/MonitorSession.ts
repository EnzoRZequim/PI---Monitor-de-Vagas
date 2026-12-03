import { separarVagas } from './SeparadorVaga';
import { buscarMapa } from './MapaStorage';
import { Fatiador } from './Fatiador';
import { MotionDetector } from './MotionDetector';
import { publicarOcupacao } from './IntegracaoExterna';
import { enfileirarInferencia } from './FilaInferencia';
import { registrarOcupacao } from './OcupacaoAtual';
import type { Mapa } from '../types/Mapa';
import type { OcupacaoMapa } from '../types/Ocupacao';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, unlink } from 'fs/promises';
import { TEMP_DIR } from '../config/paths';

export type SessionStatus = 'IDLE' | 'OBSERVING' | 'ANALYZING' | 'WAITING' | 'STOPPED' | 'COMPLETED' | 'ERROR';

export interface MonitorConfig {
  sessionId: string;
  mapaId: string;
  videoPath: string;
  videoUrl?: string;
  useMask: boolean;
  useMotionOptimization: boolean;
  intervalSeconds: number;
  onResult: (resultado: MonitorResult) => void;
  onStatus: (status: SessionStatus, info?: any) => void;
  onError: (erro: string) => void;
  onStreamDown?: (motivo: string) => void;
}

export interface VagaRegion {
  id: string;
  nome: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MonitorResult {
  sessionId: string;
  frame: number;
  totalFrames: number;
  timestamp: string;
  ocupacao: OcupacaoMapa;
  motionDetected: boolean;
  motionInfo: { changedPixels: number; totalPixels: number; ratio: number } | null;
}

type ResultadoProcessamento = 'analisado' | 'ignorado' | 'erro';

const MAX_FRAMES_EM_DISCO = 3;
const WATCHDOG_SEM_FRAME_MS = 60000;

export class MonitorSession {
  private config: MonitorConfig;
  private mapa: Mapa | null = null;
  private detector: MotionDetector;
  private frames: string[] = [];
  private currentFrameIndex = 0;
  private ultimoFrameNumero = 0;
  private timer: NodeJS.Timeout | null = null;
  private status: SessionStatus = 'IDLE';
  private lastAnalysisTime = 0;
  private motionStartTime: number | null = null;
  private stopped = false;
  private iniciou = false;
  private readonly cancelamento = new AbortController();
  private readonly execucao = randomUUID();
  private capturaAoVivo: { parar: () => void } | null = null;
  private outputDirAoVivo = '';
  private ultimaOcupacao: OcupacaoMapa | null = null;
  private watchdog: NodeJS.Timeout | null = null;

  constructor(config: MonitorConfig) {
    this.config = config;
    this.detector = new MotionDetector();
  }

  async start(): Promise<void> {
    if (this.stopped || this.iniciou) return;
    this.iniciou = true;
    try {
      this.status = 'IDLE';
      this.config.onStatus('IDLE', { message: 'Carregando mapa...' });

      this.mapa = await buscarMapa(this.config.mapaId);
      if (this.stopped) return;
      if (!this.mapa) {
        throw new Error('Mapa não encontrado.');
      }

      if (this.config.videoUrl) {
        await this.iniciarMonitoramentoAoVivo();
        return;
      }

      this.config.onStatus('IDLE', { message: 'Extraindo frames do vídeo...' });
      const outputDir = path.join(TEMP_DIR, `frames_${this.config.sessionId}_${this.execucao}`);
      this.frames = await Fatiador.extractFrames({
        inputPath: this.config.videoPath,
        outputDir: outputDir,
        signal: this.cancelamento.signal,
        intervalSeconds: this.config.intervalSeconds,
      });

      if (this.stopped) return;
      if (this.frames.length === 0) {
        throw new Error('Nenhum frame extraído do vídeo.');
      }

      this.currentFrameIndex = 0;
      this.lastAnalysisTime = Date.now();

      this.config.onStatus('IDLE', { message: 'Iniciando monitoramento...' });
      await this.processNextFrame();
    } catch (err: any) {
      if (this.stopped) return;
      this.stop();
      this.status = 'ERROR';
      this.config.onError(err.message || 'Erro ao iniciar monitoramento.');
      this.config.onStatus('ERROR', { error: err.message });
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelamento.abort();
    this.status = 'STOPPED';

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.watchdog) {
      clearInterval(this.watchdog);
      this.watchdog = null;
    }

    if (this.capturaAoVivo) {
      this.capturaAoVivo.parar();
      this.capturaAoVivo = null;
    }

    this.detector.reset();
    this.config.onStatus('STOPPED', { message: 'Monitoramento parado pelo usuário.' });
  }

  private async iniciarMonitoramentoAoVivo(): Promise<void> {
    this.outputDirAoVivo = path.join(TEMP_DIR, `frames_${this.config.sessionId}_${this.execucao}`);

    await mkdir(this.outputDirAoVivo, { recursive: true });
    if (this.stopped) return;

    this.config.onStatus('OBSERVING', {
      message: 'Conectando ao vídeo em tempo real...',
    });

    this.capturaAoVivo = Fatiador.iniciarCapturaAoVivo({
      url: this.config.videoUrl!,
      outputDir: this.outputDirAoVivo,
      intervalSeconds: this.config.intervalSeconds,
      onFim: (motivo) => {
        if (this.stopped) return;
        this.config.onStatus('ERROR', { error: `Captura interrompida: ${motivo}` });
        if (this.config.onStreamDown) {
          this.config.onStreamDown(motivo);
        }
      },
    });

    this.currentFrameIndex = 0;
    this.ultimoFrameNumero = 0;
    this.lastAnalysisTime = 0;

    await this.aguardarPrimeiroFrame();
    if (this.stopped) return;
    this.lastAnalysisTime = Date.now() - this.config.intervalSeconds * 1000;

    this.config.onStatus('OBSERVING', {
      message: 'Monitoramento ao vivo iniciado.',
    });

    void this.monitorarFramesAoVivo();
    this.iniciarWatchdog();
  }

  private async aguardarPrimeiroFrame(): Promise<void> {
    const tempoMaximo = 30000;
    const inicio = Date.now();

    while (!this.stopped && Date.now() - inicio < tempoMaximo) {
      const arquivos = await readdir(this.outputDirAoVivo);
      const frames = arquivos.filter(
        (arquivo) => arquivo.startsWith('frame-') && arquivo.endsWith('.jpg')
      );

      if (frames.length > 0) {
        console.log('[MONITOR] primeiro frame detectado:', frames[0]);
        return;
      }

      await new Promise<void>((resolve) => setTimeout(resolve, 500));
    }

    if (!this.stopped) {
      throw new Error('Não foi possível receber frames do vídeo em tempo real.');
    }
  }

  private async monitorarFramesAoVivo(): Promise<void> {
    try {
      while (!this.stopped) {
        const arquivos = await readdir(this.outputDirAoVivo);

        const frames = arquivos
          .filter(
            (arquivo) => arquivo.startsWith('frame-') && arquivo.endsWith('.jpg')
          )
          .map((arquivo) => {
            const numero = Number.parseInt(arquivo.slice('frame-'.length, -'.jpg'.length), 10);
            return { numero, caminho: path.join(this.outputDirAoVivo, arquivo) };
          })
          .filter((item) => !Number.isNaN(item.numero))
          .sort((a, b) => a.numero - b.numero);

        this.frames = frames.map((item) => item.caminho);

        const novosFrames = frames.filter((item) => item.numero > this.ultimoFrameNumero);

        if (novosFrames.length > 0) {
          console.log('[MONITOR] novos frames detectados:', novosFrames.length);
        }

        for (const item of novosFrames) {
          if (this.stopped) return;

          await this.processarFrame(item.caminho, item.numero);
          if (this.stopped) return;
          this.ultimoFrameNumero = item.numero;
          await this.limparFramesAntigos(item.numero);
        }

        await new Promise<void>((resolve) => setTimeout(resolve, 500));
      }
    } catch (erro: any) {
      if (!this.stopped) {
        console.error('[MONITOR] erro no loop de frames ao vivo:', erro.message);
        this.config.onError(erro.message || 'Erro no monitoramento ao vivo.');
        this.config.onStatus('ERROR', { error: erro.message });
        if (this.config.onStreamDown) this.config.onStreamDown('Falha no loop de frames.');
        else this.stop();
      }
    }
  }

  private async limparFramesAntigos(numeroAtual: number): Promise<void> {
    const arquivos = await readdir(this.outputDirAoVivo);
    const frames = arquivos.filter(
      (arquivo) => arquivo.startsWith('frame-') && arquivo.endsWith('.jpg')
    );

    const numeros = frames
      .map((arquivo) => Number.parseInt(arquivo.slice('frame-'.length, -'.jpg'.length), 10))
      .filter((numero) => !Number.isNaN(numero))
      .sort((a, b) => a - b);

    const aRemover = numeros.filter((numero) => numero < numeroAtual - (MAX_FRAMES_EM_DISCO - 1));

    for (const numero of aRemover) {
      const caminho = path.join(this.outputDirAoVivo, `frame-${String(numero).padStart(4, '0')}.jpg`);
      await unlink(caminho).catch(() => { });
    }
  }

  private iniciarWatchdog(): void {
    if (this.stopped || this.watchdog) return;

    this.watchdog = setInterval(() => {
      if (this.stopped) return;

      const agora = Date.now();
      const tempoSemAnalise = agora - this.lastAnalysisTime;

      if (tempoSemAnalise > WATCHDOG_SEM_FRAME_MS) {
        console.error('[MONITOR] watchdog: sem análise há', tempoSemAnalise, 'ms');
        this.config.onStatus('ERROR', { error: 'Sem frames novos por tempo prolongado.' });
        if (this.config.onStreamDown) {
          this.config.onStreamDown('sem frames novos');
        }
      }
    }, WATCHDOG_SEM_FRAME_MS);
  }

  private getVagaRegions(): VagaRegion[] {
    if (!this.mapa) return [];
    const regions: VagaRegion[] = [];
    const largura = this.mapa.Largura || 640;
    const altura = this.mapa.Altura || 640;

    for (const vaga of this.mapa.Vagas) {
      const xs = vaga.Pontos.map((p) => p.X * largura);
      const ys = vaga.Pontos.map((p) => p.Y * altura);
      const x = Math.max(0, Math.floor(Math.min(...xs)));
      const y = Math.max(0, Math.floor(Math.min(...ys)));
      const w = Math.max(1, Math.min(largura - x, Math.ceil(Math.max(...xs) - Math.min(...xs))));
      const h = Math.max(1, Math.min(altura - y, Math.ceil(Math.max(...ys) - Math.min(...ys))));

      regions.push({
        id: vaga.ID,
        nome: vaga.Nome,
        x,
        y,
        w,
        h,
      });
    }
    return regions;
  }

  private async processNextFrame(): Promise<void> {
    if (this.stopped) return;
    if (this.currentFrameIndex >= this.frames.length) {
      this.status = 'COMPLETED';
      this.config.onStatus('COMPLETED', { message: 'Vídeo processado completamente.' });
      return;
    }

    const framePath = this.frames[this.currentFrameIndex];

    if (!framePath) {
      this.currentFrameIndex++;
      this.timer = setTimeout(() => this.processNextFrame(), 500);
      return;
    }

    const resultado = await this.processarFrame(
      framePath,
      this.currentFrameIndex
    );

    if (this.stopped) return;

    this.currentFrameIndex++;

    if (resultado === 'analisado') {
      this.timer = setTimeout(
        () => this.processNextFrame(),
        this.config.intervalSeconds * 1000
      );
      return;
    }

    if (resultado === 'erro') {
      this.timer = setTimeout(() => this.processNextFrame(), 1000);
      return;
    }

    this.timer = setTimeout(() => this.processNextFrame(), 500);
  }

  private async processarFrame(
    framePath: string,
    indice: number
  ): Promise<ResultadoProcessamento> {
    if (this.stopped) return 'ignorado';
    const fs = await import('fs/promises');
    const frameBuffer = await fs.readFile(framePath);
    if (this.stopped) return 'ignorado';
    const agora = Date.now();

    const regions = this.getVagaRegions();

    let motionDetected = false;
    let motionInfo: { changedPixels: number; totalPixels: number; ratio: number } | null = null;

    if (this.config.useMotionOptimization) {
      const result = await this.detector.detect(
        frameBuffer,
        this.config.useMask,
        regions.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }))
      );
      if (this.stopped) {
        this.detector.reset();
        return 'ignorado';
      }
      motionDetected = result.motionDetected;
      motionInfo = { changedPixels: result.changedPixels, totalPixels: result.totalPixels, ratio: result.ratio };
    }

    let deveAnalisar = false;

    if (!this.config.useMotionOptimization) {
      const passouIntervalo = agora - this.lastAnalysisTime >= this.config.intervalSeconds * 1000;
      if (passouIntervalo) {
        deveAnalisar = true;
      }
    } else {
      if (motionDetected) {
        if (this.motionStartTime === null) {
          this.motionStartTime = agora;
          this.status = 'OBSERVING';
          this.config.onStatus('OBSERVING', {
            message: 'Movimento detectado nas vagas, aguardando confirmação de 5s...',
            motionRatio: motionInfo?.ratio ?? 0,
          });
        }

        const tempoMovimento = agora - this.motionStartTime;
        if (tempoMovimento >= 5000) {
          deveAnalisar = true;
          this.motionStartTime = null;
        }
      } else {
        if (this.motionStartTime !== null) {
          deveAnalisar = true;
          this.motionStartTime = null;
          this.status = 'IDLE';
          this.config.onStatus('IDLE', {
            message: 'Movimento cessou, analisando estado atual das vagas...',
            motionRatio: motionInfo?.ratio ?? 0,
          });
        }
      }
    }

    if (!deveAnalisar) {
      return 'ignorado';
    }

    this.status = 'ANALYZING';
    this.lastAnalysisTime = agora;

    this.config.onStatus('ANALYZING', {
      message: 'Analisando vagas com IA...',
      frame: indice + 1,
      totalFrames: this.frames.length,
    });

    try {
      const ocupacao = await enfileirarInferencia(async () => {
        if (this.stopped) return null;
        return separarVagas(frameBuffer, this.mapa!);
      });
      if (this.stopped || !ocupacao) return 'ignorado';

      const houveMudanca = this.compararOcupacao(ocupacao);

      if (houveMudanca) {
        this.ultimaOcupacao = ocupacao;
        registrarOcupacao(ocupacao);
        publicarOcupacao(this.mapa!, ocupacao);
      }

      const resultado: MonitorResult = {
        sessionId: this.config.sessionId,
        frame: indice + 1,
        totalFrames: this.frames.length,
        timestamp: new Date().toISOString(),
        ocupacao,
        motionDetected,
        motionInfo,
      };

      this.config.onResult(resultado);

      this.status = 'WAITING';
      this.config.onStatus('WAITING', {
        message: `Aguardando próximo frame (${this.config.intervalSeconds}s)...`,
        nextFrameIn: this.config.intervalSeconds,
      });

      return 'analisado';
    } catch (err: any) {
      if (this.stopped) return 'ignorado';
      this.config.onError(err.message || 'Erro na análise de ocupação.');
      return 'erro';
    }
  }

  private compararOcupacao(nova: OcupacaoMapa): boolean {
    if (!this.ultimaOcupacao) return true;

    const anterior = new Map(
      this.ultimaOcupacao.Vagas.map((vaga) => [vaga.ID, vaga.Ocupada])
    );

    for (const vaga of nova.Vagas) {
      const estadoAnterior = anterior.get(vaga.ID);
      if (estadoAnterior === undefined || estadoAnterior !== vaga.Ocupada) {
        return true;
      }
    }

    return false;
  }
}
