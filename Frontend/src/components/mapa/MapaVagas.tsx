import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDecay, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg';

import { BotaoCircular } from '@/components/botoes/BotaoCircular';
import type { Planta, Ponto, VagaPlanta } from '@/dados/mapaVagas';
import { animacao, cores, espaco, fontes, mapa, tamanhoFonte } from '@/theme';

type Props = {
  planta: Planta;
  // IDs das vagas ocupadas
  ocupadas: ReadonlySet<string>;
  // Lido por leitores de tela no lugar do mapa
  descricao: string;
  // Ainda sem análise da câmera: as vagas aparecem neutras, sem dizer que estão livres
  semOcupacao?: boolean;
};

// Respiro em volta da planta (em unidades do Figma, onde a escala 1 mostra as vagas com 101x37)
const MARGEM = 24;
// Zoom máximo: o dobro do tamanho do Figma (ou mais, quando a planta já abre ampliada)
const ZOOM_MAXIMO = 2;
// Dá para afastar além do "mapa inteiro": metade dessa escala
const ZOOM_MINIMO_RELATIVO = 0.5;
// O arrasto é livre. Só impede que a planta se perca por completo: este tanto (em px) dela sempre fica
// à vista, e o botão de recentralizar a traz de volta
const VISIVEL_MINIMO = 96;
// Quanto da velocidade do dedo sobra a cada milissegundo depois de soltar (inércia do arrasto)
const DESACELERACAO = 0.997;

const ponto = (p: Ponto, planta: Planta) => ({ x: p.X * planta.Largura + MARGEM, y: p.Y * planta.Altura + MARGEM });

// Contorno do quadrilátero com os cantos arredondados (raio do Figma)
function caminhoArredondado(pontos: { x: number; y: number }[], raio: number) {
  const n = pontos.length;
  return (
    pontos
      .map((p1, i) => {
        const p0 = pontos[(i + n - 1) % n];
        const p2 = pontos[(i + 1) % n];
        const d1 = Math.hypot(p0.x - p1.x, p0.y - p1.y);
        const d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const r = Math.min(raio, d1 / 2, d2 / 2);
        const a = { x: p1.x + ((p0.x - p1.x) / d1) * r, y: p1.y + ((p0.y - p1.y) / d1) * r };
        const b = { x: p1.x + ((p2.x - p1.x) / d2) * r, y: p1.y + ((p2.y - p1.y) / d2) * r };
        return `${i === 0 ? 'M' : 'L'}${a.x} ${a.y}Q${p1.x} ${p1.y} ${b.x} ${b.y}`;
      })
      .join('') + 'Z'
  );
}

// Mistura duas cores "#rrggbb" (t de 0 a 1)
function misturar(de: string, para: string, t: number) {
  const canal = (cor: string, i: number) => parseInt(cor.slice(1 + i * 2, 3 + i * 2), 16);
  const c = (i: number) => Math.round(canal(de, i) + (canal(para, i) - canal(de, i)) * t);
  return `rgb(${c(0)}, ${c(1)}, ${c(2)})`;
}

// Progresso de 0 (livre) a 1 (ocupada): anima só quando a vaga troca de estado
function useProgresso(ocupada: boolean) {
  const [progresso, setProgresso] = useState(ocupada ? 1 : 0);
  const anterior = useRef(ocupada);

  useEffect(() => {
    if (anterior.current === ocupada) return;
    anterior.current = ocupada;
    const de = ocupada ? 0 : 1;
    const para = ocupada ? 1 : 0;
    let inicio: number | undefined;
    let quadro = 0;

    const passo = (agora: number) => {
      inicio ??= agora;
      const t = Math.min((agora - inicio) / animacao.duracao, 1);
      setProgresso(de + (para - de) * t);
      if (t < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [ocupada]);

  return progresso;
}

type VagaProps = { vaga: VagaPlanta; planta: Planta; ocupada: boolean; neutra: boolean };

// Posição, escala e giro de um ícone dentro da vaga. Os ícones são desenhados em coordenadas locais
// (x para a frente, y para o lado) e `pt` leva cada ponto para o mapa já girado e escalado.
type Pose = { x: number; y: number; k: number; cos: number; sin: number };

const poseDe = (x: number, y: number, k: number, angulo = 0): Pose => ({ x, y, k, cos: Math.cos(angulo), sin: Math.sin(angulo) });
const pt = (pose: Pose, dx: number, dy: number) => ({
  x: pose.x + (dx * pose.cos - dy * pose.sin) * pose.k,
  y: pose.y + (dx * pose.sin + dy * pose.cos) * pose.k,
});
const coord = (pose: Pose, dx: number, dy: number) => {
  const ponto = pt(pose, dx, dy);
  return `${ponto.x} ${ponto.y}`;
};

// Caixa do carro nas coordenadas locais: 52 de comprimento e 30 de largura (com os retrovisores)
const CARRO_COMPRIMENTO = 52;
const CARRO_LARGURA = 30;
// Quanto da vaga o carro ocupa (o resto é folga)
const PREENCHIMENTO_CARRO = 0.78;

// Tamanho e direção da vaga: o lado maior é por onde o carro se alinha. O ângulo fica entre -90 e 90 graus
// para o carro nunca aparecer de cabeça para baixo.
function medidasDaVaga(pontos: { x: number; y: number }[]) {
  const [a, b, c, d] = pontos;
  if (!a || !b || !c || !d) return null;
  const lado = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(q.x - p.x, q.y - p.y);
  const largura = (lado(a, b) + lado(d, c)) / 2;
  const altura = (lado(b, c) + lado(a, d)) / 2;
  const horizontal = largura >= altura;
  const vx = horizontal ? b.x - a.x + (c.x - d.x) : c.x - b.x + (d.x - a.x);
  const vy = horizontal ? b.y - a.y + (c.y - d.y) : c.y - b.y + (d.y - a.y);
  let angulo = Math.atan2(vy, vx);
  if (angulo > Math.PI / 2) angulo -= Math.PI;
  else if (angulo <= -Math.PI / 2) angulo += Math.PI;
  return { longo: Math.max(largura, altura), curto: Math.min(largura, altura), angulo };
}

// Vaga do Figma: preenchimento a 50% e contorno sólido. Verde livre, vermelha ocupada; a preferencial
// é azul quando livre e, ocupada, fica vermelha mas mantém o contorno azul e o símbolo.
const Vaga = memo(function Vaga({ vaga, planta, ocupada, neutra }: VagaProps) {
  const progresso = useProgresso(ocupada);
  const pontos = vaga.Pontos.map((p) => ponto(p, planta));
  const xs = pontos.map((p) => p.x);
  const ys = pontos.map((p) => p.y);
  const centroX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const centroY = (Math.min(...ys) + Math.max(...ys)) / 2;

  const preferencial = vaga.Tipo === 'preferencial';
  const preenchimento = neutra ? mapa.linha : misturar(preferencial ? mapa.preferencial : mapa.livre, mapa.ocupada, progresso);
  const contorno = preferencial && !neutra ? mapa.preferencial : preenchimento;

  // Os ícones acompanham o tamanho e a direção da vaga, para caber dentro dela em qualquer formato
  const medidas = medidasDaVaga(pontos);
  const comprimento = medidas?.longo ?? Math.max(...xs) - Math.min(...xs);
  const largura = medidas?.curto ?? Math.max(...ys) - Math.min(...ys);
  const k = Math.min((comprimento * PREENCHIMENTO_CARRO) / CARRO_COMPRIMENTO, (largura * PREENCHIMENTO_CARRO) / CARRO_LARGURA);
  const angulo = medidas?.angulo ?? 0;

  return (
    <>
      <Path
        d={caminhoArredondado(pontos, mapa.raioVaga)}
        fill={preenchimento}
        fillOpacity={mapa.opacidadePreenchimento}
        stroke={contorno}
        strokeWidth={mapa.espessuraContorno}
      />
      {preferencial && <Cadeirante pose={poseDe(ocupada ? centroX - 30 * k : centroX, centroY, k)} />}
      {ocupada && (
        <Carro
          pose={
            preferencial
              ? poseDe(centroX + 16 * k * Math.cos(angulo), centroY + 16 * k * Math.sin(angulo), k * 0.7, angulo)
              : poseDe(centroX, centroY, k, angulo)
          }
        />
      )}
    </>
  );
});

// Símbolo de acesso (pessoa em cadeira de rodas), desenhado em um quadrado de 24 centrado na pose. Fica
// sempre de pé: é um símbolo, não gira com a vaga.
function Cadeirante({ pose }: { pose: Pose }) {
  const { k } = pose;
  const cabeca = pt(pose, -2, -9);
  const roda = pt(pose, -1.5, 5.5);
  return (
    <>
      <Circle cx={cabeca.x} cy={cabeca.y} r={2.4 * k} fill={cores.textoInverso} />
      <Path
        d={`M${coord(pose, -2, -5)}L${coord(pose, -2, 3)}L${coord(pose, 5, 3)}L${coord(pose, 8, 9)}M${coord(pose, -2, -1)}L${coord(pose, 4, -1)}`}
        stroke={cores.textoInverso}
        strokeWidth={2.2 * k}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx={roda.x} cy={roda.y} r={5.5 * k} stroke={cores.textoInverso} strokeWidth={2.2 * k} fill="none" />
    </>
  );
}

// Carro visto de cima, de frente para a direita, em uma caixa de 52x24 (30 com os retrovisores) centrada
// na pose. Todos os pontos passam por `pt`, então o carro gira e escala junto com a vaga.
function Carro({ pose }: { pose: Pose }) {
  const c = (dx: number, dy: number) => coord(pose, dx, dy);
  const retangulo = (x1: number, y1: number, x2: number, y2: number) =>
    `M${c(x1, y1)}L${c(x2, y1)}L${c(x2, y2)}L${c(x1, y2)}Z`;
  const poligono = (...pontos: [number, number][]) => pontos.map(([dx, dy]) => c(dx, dy).replace(' ', ',')).join(' ');
  return (
    <>
      {/* Carroceria, com a frente mais arredondada que a traseira */}
      <Path
        d={`M${c(-22, -12)}L${c(14, -12)}Q${c(26, -12)} ${c(26, -4)}L${c(26, 4)}Q${c(26, 12)} ${c(14, 12)}L${c(-22, 12)}Q${c(-26, 12)} ${c(-26, 8)}L${c(-26, -8)}Q${c(-26, -12)} ${c(-22, -12)}Z`}
        fill={cores.textoInverso}
      />
      {/* Retrovisores */}
      <Path d={retangulo(7, -15, 12, -11)} fill={cores.textoInverso} />
      <Path d={retangulo(7, 11, 12, 15)} fill={cores.textoInverso} />
      {/* Para-brisa e vidro traseiro */}
      <Polygon points={poligono([4, -8], [15, -6], [15, 6], [4, 8])} fill={mapa.ocupada} />
      <Polygon points={poligono([-16, -6.5], [-11, -7.5], [-11, 7.5], [-16, 6.5])} fill={mapa.ocupada} />
    </>
  );
}

function limitar(valor: number, minimo: number, maximo: number) {
  'worklet';
  return Math.min(Math.max(valor, minimo), maximo);
}

// Menor e maior posição do mapa: bem folgados, para o arrasto não ter parede
function limitesDoArrasto(conteudo: number, area: number): [number, number] {
  'worklet';
  const visivel = Math.min(VISIVEL_MINIMO, conteudo, area);
  return [visivel - conteudo, area - visivel];
}

// Mantém um pedaço do mapa à vista, sem prender o resto
function solto(posicao: number, conteudo: number, area: number) {
  'worklet';
  const [menor, maior] = limitesDoArrasto(conteudo, area);
  return limitar(posicao, menor, maior);
}

// Planta com zoom (pinça, toque duplo e roda do mouse) e arrasto, no estilo dos mapas de navegação
export function MapaVagas({ planta, ocupadas, descricao, semOcupacao = false }: Props) {
  const [area, setArea] = useState({ largura: 0, altura: 0 });
  const areaRef = useRef<View>(null);

  const larguraConteudo = planta.Largura + MARGEM * 2;
  const alturaConteudo = planta.Altura + MARGEM * 2;
  // Escala em que a planta inteira cabe na área; é também o menor zoom
  const ajuste =
    area.largura > 0 && area.altura > 0 ? Math.min(area.largura / larguraConteudo, area.altura / alturaConteudo) : 0;
  const maximo = Math.max(ZOOM_MAXIMO, ajuste * 2);

  const escala = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const areaLargura = useSharedValue(0);
  const areaAltura = useSharedValue(0);
  // Escala do "mapa inteiro" (usada no toque duplo) e a menor escala permitida ao afastar
  const minimo = useSharedValue(1);
  const menor = useSharedValue(1);
  const escalaInicial = useSharedValue(1);
  const xInicial = useSharedValue(0);
  const yInicial = useSharedValue(0);

  // Abre (e reabre, se a área mudar de tamanho) com a planta inteira centralizada
  useEffect(() => {
    if (!ajuste) return;
    areaLargura.set(area.largura);
    areaAltura.set(area.altura);
    minimo.set(ajuste);
    menor.set(ajuste * ZOOM_MINIMO_RELATIVO);
    escala.set(ajuste);
    x.set((area.largura - larguraConteudo * ajuste) / 2);
    y.set((area.altura - alturaConteudo * ajuste) / 2);
  }, [ajuste, area, larguraConteudo, alturaConteudo, areaLargura, areaAltura, minimo, menor, escala, x, y]);

  const gestos = useMemo(() => {
    const arrastar = Gesture.Pan()
      .maxPointers(1)
      .onStart(() => {
        // Tocar de novo interrompe a inércia do arrasto anterior
        cancelAnimation(x);
        cancelAnimation(y);
        xInicial.set(x.get());
        yInicial.set(y.get());
      })
      .onUpdate((e) => {
        x.set(solto(xInicial.get() + e.translationX, larguraConteudo * escala.get(), areaLargura.get()));
        y.set(solto(yInicial.get() + e.translationY, alturaConteudo * escala.get(), areaAltura.get()));
      })
      // Ao soltar, o mapa segue na velocidade do dedo e vai parando aos poucos
      .onEnd((e) => {
        x.set(
          withDecay({
            velocity: e.velocityX,
            deceleration: DESACELERACAO,
            clamp: limitesDoArrasto(larguraConteudo * escala.get(), areaLargura.get()),
          }),
        );
        y.set(
          withDecay({
            velocity: e.velocityY,
            deceleration: DESACELERACAO,
            clamp: limitesDoArrasto(alturaConteudo * escala.get(), areaAltura.get()),
          }),
        );
      });

    // O ponto sob os dedos continua sob os dedos enquanto o zoom muda
    const pinca = Gesture.Pinch()
      .onStart(() => {
        cancelAnimation(x);
        cancelAnimation(y);
        escalaInicial.set(escala.get());
        xInicial.set(x.get());
        yInicial.set(y.get());
      })
      .onUpdate((e) => {
        const nova = limitar(escalaInicial.get() * e.scale, menor.get(), maximo);
        const px = (e.focalX - xInicial.get()) / escalaInicial.get();
        const py = (e.focalY - yInicial.get()) / escalaInicial.get();
        escala.set(nova);
        x.set(solto(e.focalX - px * nova, larguraConteudo * nova, areaLargura.get()));
        y.set(solto(e.focalY - py * nova, alturaConteudo * nova, areaAltura.get()));
      });

    // Toque duplo: aproxima no ponto tocado (vagas no tamanho do Figma) ou volta à planta inteira
    const duploToque = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd((e) => {
        const atual = escala.get();
        const alvo = atual < minimo.get() * 1.5 ? limitar(Math.max(1, minimo.get() * 2), minimo.get(), maximo) : minimo.get();
        const px = (e.x - x.get()) / atual;
        const py = (e.y - y.get()) / atual;
        const config = { duration: animacao.duracao };
        escala.set(withTiming(alvo, config));
        x.set(withTiming(solto(e.x - px * alvo, larguraConteudo * alvo, areaLargura.get()), config));
        y.set(withTiming(solto(e.y - py * alvo, alturaConteudo * alvo, areaAltura.get()), config));
      });

    return Gesture.Race(duploToque, Gesture.Simultaneous(pinca, arrastar));
  }, [larguraConteudo, alturaConteudo, maximo, escala, x, y, areaLargura, areaAltura, minimo, menor, escalaInicial, xInicial, yInicial]);

  // Na web a roda do mouse (e a pinça do touchpad) dá zoom no ponto sob o cursor, e o arrasto e a
  // pinça são do mapa, e não da página
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const no = areaRef.current as unknown as HTMLElement | null;
    if (!no) return;
    no.style.touchAction = 'none';

    const aoRolar = (e: WheelEvent) => {
      e.preventDefault();
      const caixa = no.getBoundingClientRect();
      const fx = e.clientX - caixa.left;
      const fy = e.clientY - caixa.top;
      const atual = escala.get();
      const nova = limitar(atual * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), menor.get(), maximo);
      const px = (fx - x.get()) / atual;
      const py = (fy - y.get()) / atual;
      escala.set(nova);
      x.set(solto(fx - px * nova, larguraConteudo * nova, areaLargura.get()));
      y.set(solto(fy - py * nova, alturaConteudo * nova, areaAltura.get()));
    };
    no.addEventListener('wheel', aoRolar, { passive: false });
    return () => no.removeEventListener('wheel', aoRolar);
  }, [larguraConteudo, alturaConteudo, maximo, escala, x, y, areaLargura, areaAltura, menor]);

  const estiloMapa = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: escala.get() }],
  }));

  const recentralizar = () => {
    const config = { duration: animacao.duracao };
    escala.set(withTiming(ajuste, config));
    x.set(withTiming((area.largura - larguraConteudo * ajuste) / 2, config));
    y.set(withTiming((area.altura - alturaConteudo * ajuste) / 2, config));
  };

  // O backend não tem entrada nem paredes: só aparecem quando a planta os traz
  const entrada = planta.Entrada ? ponto(planta.Entrada, planta) : null;
  // Texto e seta da entrada, em unidades do mapa (legíveis quando se aproxima)
  const tamanhoEntrada = tamanhoFonte.lg;

  return (
    <View style={styles.raiz}>
      <GestureDetector gesture={gestos}>
        <View
          ref={areaRef}
          style={styles.area}
          onLayout={(e) => setArea({ largura: e.nativeEvent.layout.width, altura: e.nativeEvent.layout.height })}
          accessible
          accessibilityRole="image"
          accessibilityLabel={descricao}
        >
          <Animated.View style={[styles.mapa, { width: larguraConteudo, height: alturaConteudo }, estiloMapa]}>
            <Svg width={larguraConteudo} height={alturaConteudo}>
              {(planta.Linhas ?? []).map((linha, i) => {
                const de = ponto(linha.De, planta);
                const para = ponto(linha.Para, planta);
                return (
                  <Line
                    key={i}
                    x1={de.x}
                    y1={de.y}
                    x2={para.x}
                    y2={para.y}
                    stroke={mapa.linha}
                    strokeWidth={mapa.espessuraLinha}
                    strokeLinecap="round"
                  />
                );
              })}

              {planta.Vagas.map((vaga) => (
                <Vaga key={vaga.ID} vaga={vaga} planta={planta} ocupada={ocupadas.has(vaga.ID)} neutra={semOcupacao} />
              ))}

              {/* Seta da entrada, apontando para dentro do corredor */}
              {entrada && (
                <>
                  <Line
                    x1={entrada.x}
                    y1={entrada.y + 2}
                    x2={entrada.x}
                    y2={entrada.y - 14}
                    stroke={cores.primaria}
                    strokeWidth={5}
                    strokeLinecap="round"
                  />
                  <Polygon
                    points={`${entrada.x - 10},${entrada.y - 12} ${entrada.x},${entrada.y - 26} ${entrada.x + 10},${entrada.y - 12}`}
                    fill={cores.primaria}
                  />
                </>
              )}
            </Svg>

            {entrada && (
              <Text
                style={[
                  styles.entrada,
                  { left: entrada.x - 60, top: entrada.y + 4, fontSize: tamanhoEntrada, lineHeight: tamanhoEntrada },
                ]}
              >
                Entrada
              </Text>
            )}
          </Animated.View>
        </View>
      </GestureDetector>

      <View style={styles.recentralizar}>
        <BotaoCircular icone="maximize" rotulo="Mostrar o mapa inteiro" onPress={recentralizar} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: {
    flex: 1,
  },
  area: {
    flex: 1,
    overflow: 'hidden',
  },
  mapa: {
    position: 'absolute',
    left: 0,
    top: 0,
    transformOrigin: 'top left',
  },
  entrada: {
    position: 'absolute',
    width: 120,
    textAlign: 'center',
    fontFamily: fontes.inter.seminegrito,
    color: cores.primaria,
  },
  recentralizar: {
    position: 'absolute',
    right: espaco[3],
    bottom: espaco[3],
  },
});
