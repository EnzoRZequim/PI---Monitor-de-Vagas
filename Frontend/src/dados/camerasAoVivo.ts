import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { listarCameras, type CameraComStatus } from '@/dados/cameras';

// Intervalo entre as atualizações da lista de câmeras e dos status delas
const INTERVALO_ATUALIZACAO = 5000;

export const ERRO_SEM_SERVIDOR = 'Não foi possível falar com o servidor. Confira se o backend está rodando.';

// Últimas câmeras carregadas: as telas já abrem com elas enquanto a nova lista chega
let ultimasCameras: CameraComStatus[] | null = null;

// Câmeras do backend com o status de cada uma, atualizadas a cada intervalo enquanto a tela está em foco.
// `cameras` é null até a primeira resposta; `erro` fica preenchido enquanto o servidor não responde.
export function useCameras() {
  const [cameras, setCameras] = useState<CameraComStatus[] | null>(ultimasCameras);
  const [erro, setErro] = useState('');

  const recarregar = useCallback(async () => {
    try {
      ultimasCameras = await listarCameras();
      setCameras(ultimasCameras);
      setErro('');
    } catch {
      setErro(ERRO_SEM_SERVIDOR);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void recarregar();
      const id = setInterval(() => void recarregar(), INTERVALO_ATUALIZACAO);
      return () => clearInterval(id);
    }, [recarregar]),
  );

  return { cameras, erro, recarregar };
}
