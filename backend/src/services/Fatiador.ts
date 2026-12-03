import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import { mkdir, readdir } from 'fs/promises';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';

// Configura o caminho do binário ffmpeg (fornecido pelo @ffmpeg-installer/ffmpeg)
ffmpeg.setFfmpegPath(ffmpegInstaller.path);

export interface FrameExtractOptions {
  inputPath: string;
  outputDir: string;
  intervalSeconds?: number;
  signal?: AbortSignal;
}

export interface CapturaAoVivoOptions {
  url: string;
  outputDir: string;
  intervalSeconds?: number;
  onFim?: (motivo: string) => void;
}

export interface CapturaAoVivo {
  parar: () => void;
}

export class Fatiador {
  /**
   * Extrai frames de um vídeo usando ffmpeg.
   * Por padrão extrai 1 frame a cada `intervalSeconds` (padrão: 5s).
   * Retorna a lista de caminhos dos frames extraídos, ordenados.
   */
  static async extractFrames(opts: FrameExtractOptions): Promise<string[]> {
    await mkdir(opts.outputDir, { recursive: true });
    opts.signal?.throwIfAborted();
    const interval = opts.intervalSeconds ?? 5;

    return new Promise<string[]>((resolve, reject) => {
      const command = ffmpeg(opts.inputPath);
      const cancelar = () => {
        try { command.kill('SIGKILL'); } catch { /* ainda iniciando */ }
        reject(new Error('Extração cancelada.'));
      };
      const limpar = () => opts.signal?.removeEventListener('abort', cancelar);
      opts.signal?.addEventListener('abort', cancelar, { once: true });
      command
        .noAudio()
        .outputOptions('-vf', `fps=1/${interval}`)
        .outputOptions('-q:v', '2')
        .output(path.join(opts.outputDir, 'frame-%04d.jpg'))
        .on('start', () => {
          if (opts.signal?.aborted) cancelar();
        })
        .on('end', async () => {
          limpar();
          if (opts.signal?.aborted) return;
          try {
            const files = await readdir(opts.outputDir);
            const frames = files
              .filter((f) => f.startsWith('frame-') && f.endsWith('.jpg'))
              .sort()
              .map((f) => path.join(opts.outputDir, f));
            resolve(frames);
          } catch (err) {
            reject(err);
          }
        })
        .on('error', (erro) => {
          limpar();
          reject(erro);
        })
        .run();
    });
  }

  /**
   * Inicia a captura contínua de frames a partir de uma URL ao vivo.
   * O FFmpeg gera um frame a cada `intervalSeconds`, mas não espera o fim do vídeo.
   */
  static iniciarCapturaAoVivo(opts: CapturaAoVivoOptions): CapturaAoVivo {
    const interval = opts.intervalSeconds ?? 5;

    const ehRtsp = opts.url.toLowerCase().startsWith('rtsp://');
    const inputOptions = ehRtsp ? ['-rtsp_transport', 'tcp'] : [];

    const command = ffmpeg(opts.url);
    let parada = false;
    let terminou = false;
    const encerrar = () => {
      try { command.kill('SIGKILL'); } catch { /* ainda iniciando */ }
    };

    if (inputOptions.length > 0) {
      command.inputOptions(inputOptions);
    }

    command
      .noAudio()
      .outputOptions('-vf', `fps=1/${interval}`)
      .outputOptions('-q:v', '2')
      .output(path.join(opts.outputDir, 'frame-%04d.jpg'))
      .on('start', () => {
        if (parada) encerrar();
        else console.log('[FATIADOR] captura ao vivo iniciada.');
      })
      .on('error', () => {
        terminou = true;
        if (!parada) opts.onFim?.('Falha na captura ao vivo.');
      })
      .on('end', () => {
        terminou = true;
        if (!parada) opts.onFim?.('captura encerrada');
      })
      .run();

    return {
      parar: () => {
        parada = true;
        if (!terminou) encerrar();
      },
    };
  }
}
