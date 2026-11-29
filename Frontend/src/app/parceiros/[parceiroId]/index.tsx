import { router, useLocalSearchParams } from 'expo-router';

import { CartaoLocal } from '@/components/cartoes/CartaoLocal';
import { LocalNaoEncontrado } from '@/components/telas/LocalNaoEncontrado';
import { TelaLista } from '@/components/telas/TelaLista';
import { useTelaPequena } from '@/hooks/useTelaPequena';
import { useOcupacaoAoVivo, useOcupacaoReal } from '@/dados/ocupacaoAoVivo';
import { blocosDoParceiro, buscarParceiro, ocupacaoDoCampus, useParceiros, type Campus } from '@/dados/parceiros';
import { rotaDoCampus } from '@/rotas';

const chave = (c: Campus) => c.id;
const textoBusca = (c: Campus) => c.nome;

export default function TelaLocais() {
  const { parceiroId } = useLocalSearchParams<{ parceiroId: string }>();
  // Relê o catálogo quando a área do parceiro muda um local ou bloco
  useParceiros();
  const parceiro = buscarParceiro(parceiroId);
  const telaPequena = useTelaPequena();
  // Os números dos cartões acompanham a ocupação ao vivo dos mapas
  useOcupacaoAoVivo();
  useOcupacaoReal(blocosDoParceiro(parceiro));

  if (!parceiro) return <LocalNaoEncontrado />;

  return (
    <TelaLista
      // Nome usado no Figma (celular)
      titulo={telaPequena ? 'Locais registrados' : 'Campus registrados'}
      subtitulo={parceiro.nome}
      placeholderBusca="Buscar local"
      itens={parceiro.campi}
      chave={chave}
      textoBusca={textoBusca}
      voltarPara="/parceiros"
      renderItem={(campus) => (
        <CartaoLocal
          nome={campus.nome}
          {...ocupacaoDoCampus(campus)}
          onPress={() => router.push(rotaDoCampus(parceiro.id, campus.id))}
        />
      )}
    />
  );
}
