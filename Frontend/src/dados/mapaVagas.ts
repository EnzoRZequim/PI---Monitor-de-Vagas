// Planta 2D (vista de cima) de um bloco, montada com as vagas reais de um mapa do backend. Os tipos
// seguem o formato do backend (Vaga { ID, Nome, Pontos } com coordenadas de 0 a 1).
import type { MapaDoBackend } from '@/dados/api';

export type Ponto = { X: number; Y: number };

export type TipoVaga = 'comum' | 'preferencial';

export type VagaPlanta = {
  ID: string;
  Nome: string;
  Tipo: TipoVaga;
  // Quadrilátero da vaga, em sentido horário a partir do canto superior esquerdo
  Pontos: Ponto[];
};

export type Linha = { De: Ponto; Para: Ponto };

export type Planta = {
  // Tamanho da planta em unidades do Figma (a escala 1 mostra as vagas com 101x37)
  Largura: number;
  Altura: number;
  // Ponto onde os carros entram, na borda de baixo. Plantas montadas com os mapas do backend não têm
  // (o backend não guarda a entrada nem as paredes), e então ela não aparece
  Entrada?: Ponto;
  Vagas: VagaPlanta[];
  // Paredes e separações entre as vagas
  Linhas?: Linha[];
};

// Largura da vaga no frame "Bloco A (mapa)" do Figma: a escala 1 mostra as vagas com 101x37
const LARGURA_VAGA = 101;

// ===== Planta com as vagas reais de um mapa do backend =====

const mediana = (valores: number[]) => {
  const ordenados = [...valores].sort((a, b) => a - b);
  return ordenados[Math.floor(ordenados.length / 2)] ?? 0;
};

// Monta a planta com os polígonos reais das vagas, enquadrados na área que elas ocupam. As coordenadas
// do backend são normalizadas por eixo (0 a 1 da largura e da altura da foto), então primeiro voltam a
// pixels para não achatar as vagas. A escala deixa a vaga mediana com a largura do Figma. A perspectiva
// da câmera não é corrigida: o backend não guarda dados de calibração.
export function plantaDoMapa(mapa: MapaDoBackend): Planta {
  const vagas = mapa.Vagas.filter((vaga) => vaga.Pontos.length >= 3);
  if (vagas.length === 0) return { Largura: LARGURA_VAGA, Altura: LARGURA_VAGA, Vagas: [] };

  const emPixels = vagas.map((vaga) => ({
    vaga,
    pontos: vaga.Pontos.map((p) => ({ x: p.X * mapa.Largura, y: p.Y * mapa.Altura })),
  }));
  const todos = emPixels.flatMap((item) => item.pontos);
  const minX = Math.min(...todos.map((p) => p.x));
  const maxX = Math.max(...todos.map((p) => p.x));
  const minY = Math.min(...todos.map((p) => p.y));
  const maxY = Math.max(...todos.map((p) => p.y));

  const largurasDasVagas = emPixels.map(({ pontos }) => {
    const xs = pontos.map((p) => p.x);
    return Math.max(...xs) - Math.min(...xs);
  });
  const escala = LARGURA_VAGA / Math.max(mediana(largurasDasVagas), 1);

  const larguraPixels = Math.max(maxX - minX, 1);
  const alturaPixels = Math.max(maxY - minY, 1);

  return {
    Largura: larguraPixels * escala,
    Altura: alturaPixels * escala,
    Vagas: emPixels.map(({ vaga, pontos }) => ({
      ID: vaga.ID,
      Nome: vaga.Nome,
      Tipo: 'comum',
      Pontos: pontos.map((p) => ({ X: (p.x - minX) / larguraPixels, Y: (p.y - minY) / alturaPixels })),
    })),
  };
}
