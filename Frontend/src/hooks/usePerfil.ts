import { useEffect, useState } from 'react';

import { consultarSessao, type Perfil } from '@/dados/autenticacao';

// Perfil de quem está logado: undefined enquanto consulta, null sem sessão
export function usePerfil() {
  const [perfil, setPerfil] = useState<Perfil | null>();

  useEffect(() => {
    let ativo = true;
    consultarSessao()
      .then((sessao) => {
        if (ativo) setPerfil(sessao?.perfil ?? null);
      })
      .catch(() => {
        if (ativo) setPerfil(null);
      });
    return () => {
      ativo = false;
    };
  }, []);

  return perfil;
}
