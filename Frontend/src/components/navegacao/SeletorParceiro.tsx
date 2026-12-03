import { StyleSheet, Text, View } from 'react-native';

import { CampoSelecao } from '@/components/campos/CampoTexto';
import { selecionarParceiro, useParceiroLogado } from '@/dados/areaParceiro';
import { useTelaPequena } from '@/hooks/useTelaPequena';
import { cores, espaco, fontes, larguras, tipografia } from '@/theme';

// Só para o administrador: escolhe de qual parceiro a área mostra (e edita) os locais.
// O Figma não tem este campo; usa o select do design system.
export function SeletorParceiro() {
  const { perfil, parceiro, parceiros } = useParceiroLogado();
  const telaPequena = useTelaPequena();

  if (perfil !== 'admin' || parceiros.length === 0) return null;

  return (
    <View style={styles.seletor}>
      <Text style={styles.rotulo}>Parceiro exibido (visão do administrador)</Text>
      <CampoSelecao
        opcoes={parceiros.map((p) => ({ rotulo: p.nome, valor: p.id }))}
        valor={parceiro?.id ?? null}
        onChange={selecionarParceiro}
        placeholder="Parceiro"
        style={!telaPequena && styles.campoDesktop}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  seletor: {
    gap: espaco[2],
    marginBottom: espaco[8],
  },
  rotulo: {
    ...tipografia.pequeno,
    fontFamily: fontes.inter.medio,
    color: cores.textoSuave,
  },
  campoDesktop: {
    width: larguras.padrao,
  },
});
