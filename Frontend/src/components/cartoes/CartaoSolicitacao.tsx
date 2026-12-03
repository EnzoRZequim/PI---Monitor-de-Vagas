import { StyleSheet, Text, View } from 'react-native';

import { CaixaGradiente } from '@/components/base/CaixaGradiente';
import { Botao } from '@/components/botoes/Botao';
import { formatarCnpj } from '@/cnpj';
import type { Solicitacao } from '@/dados/solicitacoes';
import { cores, espaco, fontes, gradientes, raio, tipografia } from '@/theme';

type Props = {
  solicitacao: Solicitacao;
  // Sem as funções, os botões não aparecem (solicitações já analisadas)
  onAprovar?: () => void;
  onRecusar?: () => void;
};

// (11) 1234-5678 ou (11) 91234-5678
function formatarTelefone(digitos: string) {
  const meio = digitos.length === 11 ? 7 : 6;
  return `(${digitos.slice(0, 2)}) ${digitos.slice(2, meio)}-${digitos.slice(meio)}`;
}

// O SQLite guarda as datas em UTC, sem fuso: "2026-12-02 20:21:00"
function formatarData(valor: string) {
  const data = new Date(`${valor.replace(' ', 'T')}Z`);
  if (Number.isNaN(data.getTime())) return valor;
  return data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function resumoDaAnalise(s: Solicitacao) {
  let texto = s.status === 'aprovada' ? 'Aprovada' : 'Recusada';
  if (s.analisadaEm) texto += ` em ${formatarData(s.analisadaEm)}`;
  if (s.analisadaPor) texto += ` por ${s.analisadaPor}`;
  if (s.motivoRecusa) texto += `. Motivo: ${s.motivoRecusa}`;
  return texto;
}

// Pedido de parceria na área de administração. O Figma não tem esta tela: segue o estilo dos
// cartões (CartaoDetalhes) com os tokens do design system.
export function CartaoSolicitacao({ solicitacao: s, onAprovar, onRecusar }: Props) {
  const linhas: [string, string][] = [
    ['CNPJ', formatarCnpj(s.cnpj)],
    ['Login', s.login ?? 'sem login (pedido anterior ao campo)'],
    ['E-mail', s.email],
    ['Responsável', `${s.nomeContato} • ${formatarTelefone(s.telefone)}`],
    ['Endereço', s.endereco],
    ['Câmeras nas vagas', s.possuiCameras ? 'Sim' : 'Não'],
    ['Enviada em', formatarData(s.criadaEm)],
  ];

  return (
    <CaixaGradiente
      borda={gradientes.neutro.borda}
      fundo={cores.superficie}
      raio={raio.cartao}
      estiloConteudo={styles.conteudo}
    >
      <Text style={styles.titulo}>{s.nome}</Text>

      <View style={styles.linhas}>
        {linhas.map(([rotulo, valor]) => (
          <Text key={rotulo} style={styles.linha}>
            <Text style={styles.rotulo}>{rotulo}: </Text>
            {valor}
          </Text>
        ))}
      </View>

      {s.status !== 'pendente' && <Text style={styles.analise}>{resumoDaAnalise(s)}</Text>}

      {onRecusar && (
        <View style={styles.botoes}>
          <Botao tipo="secundario" titulo="Recusar" onPress={onRecusar} />
          {onAprovar && <Botao titulo="Aprovar" onPress={onAprovar} />}
        </View>
      )}
    </CaixaGradiente>
  );
}

const styles = StyleSheet.create({
  conteudo: {
    gap: espaco[3],
    padding: espaco[5],
  },
  titulo: {
    ...tipografia.h6,
    color: cores.primaria,
  },
  linhas: {
    gap: espaco[1],
  },
  linha: {
    ...tipografia.pequeno,
    color: cores.textoSecundario,
  },
  rotulo: {
    fontFamily: fontes.inter.seminegrito,
    color: cores.texto,
  },
  analise: {
    ...tipografia.pequeno,
    fontFamily: fontes.inter.medio,
    color: cores.primaria,
  },
  botoes: {
    marginTop: espaco[2],
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: espaco[4],
  },
});
