import { router } from 'expo-router';

import { CartaoLocal } from '@/components/cartoes/CartaoLocal';
import { TelaLista } from '@/components/telas/TelaLista';
import { useOcupacaoAoVivo, useOcupacaoReal } from '@/dados/ocupacaoAoVivo';
import { blocosDoParceiro, ocupacaoDoParceiro, useParceiros, type Parceiro } from '@/dados/parceiros';
import { rotaDoParceiro } from '@/rotas';

const chave = (p: Parceiro) => p.id;
const textoBusca = (p: Parceiro) => p.nome;

export default function TelaParceiros() {
  // Os números dos cartões acompanham a ocupação ao vivo dos mapas
  useOcupacaoAoVivo();
  // Parceiro recém-aprovado só aparece aqui depois de cadastrar o primeiro local
  const parceiros = useParceiros().filter((parceiro) => parceiro.campi.length > 0);
  useOcupacaoReal(parceiros.flatMap(blocosDoParceiro));

  return (
    <TelaLista
      titulo="Nossos parceiros"
      placeholderBusca="Buscar parceiro"
      itens={parceiros}
      chave={chave}
      textoBusca={textoBusca}
      voltarPara="/"
      renderItem={(parceiro) => (
        <CartaoLocal
          nome={parceiro.nome}
          {...ocupacaoDoParceiro(parceiro)}
          onPress={() => router.push(rotaDoParceiro(parceiro))}
        />
      )}
    />
  );
}
