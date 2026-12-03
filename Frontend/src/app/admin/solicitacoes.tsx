import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DialogoConfirmacao } from '@/components/base/DialogoConfirmacao';
import { Botao } from '@/components/botoes/Botao';
import { CampoTexto } from '@/components/campos/CampoTexto';
import { CartaoSolicitacao } from '@/components/cartoes/CartaoSolicitacao';
import { TelaParceiro } from '@/components/telas/TelaParceiro';
import {
  aprovarSolicitacao,
  listarSolicitacoes,
  recusarSolicitacao,
  type Solicitacao,
  type StatusSolicitacao,
} from '@/dados/solicitacoes';
import { cores, espaco, fontes, tipografia } from '@/theme';

const FILTROS: { titulo: string; status: StatusSolicitacao }[] = [
  { titulo: 'Pendentes', status: 'pendente' },
  { titulo: 'Aprovadas', status: 'aprovada' },
  { titulo: 'Recusadas', status: 'recusada' },
];

const LISTA_VAZIA: Record<StatusSolicitacao, string> = {
  pendente: 'Nenhuma solicitação aguardando análise.',
  aprovada: 'Nenhuma solicitação aprovada ainda.',
  recusada: 'Nenhuma solicitação recusada.',
};

type Acao = { tipo: 'aprovar' | 'recusar'; solicitacao: Solicitacao };

function mensagemDaAcao({ tipo, solicitacao }: Acao) {
  if (tipo === 'aprovar') {
    return `${solicitacao.nome} poderá entrar no app com o login "${solicitacao.login}" e a senha que cadastrou.`;
  }
  return `O pedido de ${solicitacao.nome} será recusado. O mesmo CNPJ poderá enviar uma nova solicitação depois.`;
}

// Análise dos pedidos de parceria. Só administradores chegam aqui (ver admin/_layout.tsx).
export default function TelaSolicitacoes() {
  const [status, setStatus] = useState<StatusSolicitacao>('pendente');
  const [lista, setLista] = useState<Solicitacao[]>();
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [acao, setAcao] = useState<Acao | null>(null);
  const [motivo, setMotivo] = useState('');
  const executando = useRef(false);
  // Muda depois de aprovar ou recusar, para buscar a lista de novo
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    // Descarta a resposta se o filtro mudou antes dela chegar
    let ativo = true;
    listarSolicitacoes(status)
      .then((itens) => {
        if (ativo) setLista(itens);
      })
      .catch((falha: unknown) => {
        if (!ativo) return;
        setLista([]);
        setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar as solicitações.');
      });
    return () => {
      ativo = false;
    };
  }, [status, versao]);

  // Limpa a lista no clique (e não no efeito) para mostrar "Carregando..." até a nova resposta
  function trocarFiltro(novo: StatusSolicitacao) {
    if (novo === status) return;
    setLista(undefined);
    setErro('');
    setAviso('');
    setStatus(novo);
  }

  function abrirAcao(tipo: Acao['tipo'], solicitacao: Solicitacao) {
    setAviso('');
    setMotivo('');
    setAcao({ tipo, solicitacao });
  }

  async function confirmar() {
    if (!acao || executando.current) return;
    executando.current = true;
    const { tipo, solicitacao } = acao;
    setAcao(null);
    setErro('');
    try {
      if (tipo === 'aprovar') {
        await aprovarSolicitacao(solicitacao.id);
        setAviso(`${solicitacao.nome} aprovado. O login "${solicitacao.login}" já pode entrar no app.`);
      } else {
        await recusarSolicitacao(solicitacao.id, motivo.trim());
        setAviso(`Solicitação de ${solicitacao.nome} recusada.`);
      }
      setVersao((atual) => atual + 1);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível concluir a análise.');
    } finally {
      executando.current = false;
    }
  }

  return (
    <TelaParceiro
      secao="solicitacoes"
      tituloAba="Solicitações"
      titulo="Solicitações de parceria"
      subtitulo="Aprove ou recuse os pedidos de novos parceiros"
    >
      <View style={styles.filtros} accessibilityRole="radiogroup">
        {FILTROS.map((filtro) => (
          <Botao
            key={filtro.status}
            tipo="secundario"
            titulo={filtro.titulo}
            selecionado={status === filtro.status}
            onPress={() => trocarFiltro(filtro.status)}
          />
        ))}
      </View>

      {aviso ? <Text style={styles.aviso} accessibilityRole="alert">{aviso}</Text> : null}
      {erro ? <Text style={styles.erro} accessibilityRole="alert">{erro}</Text> : null}

      {lista === undefined && <Text style={styles.vazio}>Carregando...</Text>}
      {lista?.length === 0 && !erro && <Text style={styles.vazio}>{LISTA_VAZIA[status]}</Text>}

      <View style={styles.lista}>
        {lista?.map((solicitacao) => {
          const pendente = solicitacao.status === 'pendente';
          return (
            <CartaoSolicitacao
              key={solicitacao.id}
              solicitacao={solicitacao}
              // Pedido sem login não pode virar acesso: só dá para recusar, pedindo um novo envio
              onAprovar={pendente && solicitacao.login ? () => abrirAcao('aprovar', solicitacao) : undefined}
              onRecusar={pendente ? () => abrirAcao('recusar', solicitacao) : undefined}
            />
          );
        })}
      </View>

      <DialogoConfirmacao
        visivel={acao !== null}
        titulo={acao?.tipo === 'aprovar' ? 'Aprovar parceiro?' : 'Recusar solicitação?'}
        mensagem={acao ? mensagemDaAcao(acao) : ''}
        acao={acao?.tipo === 'aprovar' ? 'Aprovar' : 'Recusar'}
        icone={acao?.tipo === 'aprovar' ? 'check' : 'x'}
        onConfirmar={confirmar}
        onCancelar={() => setAcao(null)}
      >
        {acao?.tipo === 'recusar' && (
          <CampoTexto
            value={motivo}
            onChangeText={setMotivo}
            placeholder="Motivo (opcional)"
            accessibilityLabel="Motivo da recusa"
            maxLength={500}
          />
        )}
      </DialogoConfirmacao>
    </TelaParceiro>
  );
}

const styles = StyleSheet.create({
  filtros: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: espaco[4],
    marginBottom: espaco[6],
  },
  lista: {
    gap: espaco[4],
  },
  aviso: {
    ...tipografia.pequeno,
    fontFamily: fontes.inter.medio,
    color: cores.primaria,
    marginBottom: espaco[4],
  },
  erro: {
    ...tipografia.pequeno,
    fontFamily: fontes.inter.medio,
    color: cores.perigo,
    marginBottom: espaco[4],
  },
  vazio: {
    ...tipografia.corpo,
    color: cores.textoSuave,
  },
});
