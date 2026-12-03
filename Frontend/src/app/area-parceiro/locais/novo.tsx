import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { BotaoIcone } from '@/components/botoes/BotaoIcone';
import { FormularioLocal } from '@/components/telas/FormularioLocal';
import { TelaParceiro } from '@/components/telas/TelaParceiro';
import { adminSemParceiro, SEM_PARCEIRO_APROVADO, useParceiroLogado } from '@/dados/areaParceiro';
import { cores, espaco, tipografia } from '@/theme';

export default function TelaNovoLocal() {
  const area = useParceiroLogado();

  // Administrador sem parceiro aprovado: o local não teria de quem ser
  if (adminSemParceiro(area)) {
    return (
      <TelaParceiro secao="locais" tituloAba="Novo local" titulo="Novo local" subtitulo="Cadastre local e blocos">
        <View style={styles.aviso}>
          <Text style={styles.texto}>{SEM_PARCEIRO_APROVADO}</Text>
          <BotaoIcone titulo="Ver solicitações" icone="user-check" onPress={() => router.push('/admin/solicitacoes')} />
        </View>
      </TelaParceiro>
    );
  }

  return <FormularioLocal />;
}

const styles = StyleSheet.create({
  aviso: {
    alignItems: 'flex-start',
    gap: espaco[4],
  },
  texto: {
    ...tipografia.corpo,
    color: cores.textoSuave,
  },
});
