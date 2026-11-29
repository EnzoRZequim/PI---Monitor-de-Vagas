import { useEffect, useState } from 'react';

import { buscarMapa, type MapaDoBackend } from '@/dados/api';

// Mapa do backend (com os polígonos reais das vagas) de um bloco ligado a ele. `mapa` é null enquanto
// carrega; se o backend não responde, `falhou` fica verdadeiro e quem usa mostra "Sem conexão".
export function useMapaDoBackend(mapaId: string | undefined) {
  const [estado, setEstado] = useState<{ id: string; mapa: MapaDoBackend | null; falhou: boolean } | null>(null);

  useEffect(() => {
    if (!mapaId) return;
    let ativo = true;
    buscarMapa(mapaId)
      .then((mapa) => ativo && setEstado({ id: mapaId, mapa, falhou: false }))
      .catch(() => ativo && setEstado({ id: mapaId, mapa: null, falhou: true }));
    return () => {
      ativo = false;
    };
  }, [mapaId]);

  const atual = estado?.id === mapaId ? estado : null;
  return { mapa: atual?.mapa ?? null, falhou: atual?.falhou ?? false };
}
