import { Redirect, Slot, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';

import { consultarSessao, type Perfil } from '@/dados/autenticacao';

// Telas de administração: só administradores entram. O parceiro volta para a área dele e quem não
// está logado vai para o login. As rotas do backend também exigem o perfil de administrador.
export default function LayoutAdmin() {
  const caminho = usePathname();
  const [perfil, setPerfil] = useState<Perfil | null>();

  useEffect(() => {
    let ativa = true;
    consultarSessao()
      .then((sessao) => {
        if (ativa) setPerfil(sessao?.perfil ?? null);
      })
      .catch(() => {
        if (ativa) setPerfil(null);
      });
    return () => {
      ativa = false;
    };
  }, [caminho]);

  if (perfil === undefined) return null;
  if (perfil === 'admin') return <Slot />;
  return <Redirect href={perfil === 'parceiro' ? '/area-parceiro' : '/login'} />;
}
