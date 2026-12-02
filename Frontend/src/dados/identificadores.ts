// O backend aceita IDs só com letras, números e hífens (mapas e câmeras). Aqui o ID nasce do nome que
// a pessoa digitou: sem acento, em minúsculas, com hífens no lugar dos demais caracteres.
const FORMATO_ID = /^[a-zA-Z0-9-]+$/;

export const idValido = (id: string) => FORMATO_ID.test(id);

function texto(nome: string) {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Primeiro ID livre para o nome: "bloco-a", depois "bloco-a-2", "bloco-a-3"...
// `existentes` são os IDs que já estão no backend; se outro cliente criar o mesmo ID no meio do caminho,
// o backend responde 409 e quem chamou tenta de novo (ver criarComIdLivre).
export function gerarId(nome: string, existentes: readonly string[], prefixo = '') {
  const base = `${prefixo}${texto(nome) || 'item'}`;
  const usados = new Set(existentes.map((id) => id.toLowerCase()));
  let id = base;
  for (let n = 2; usados.has(id.toLowerCase()); n++) id = `${base}-${n}`;
  return id;
}

// Tenta criar com o ID livre e, se o backend disser que ele já existe (409), tenta o próximo
export async function criarComIdLivre<T>(
  nome: string,
  existentes: readonly string[],
  criar: (id: string) => Promise<T>,
  prefixo = '',
  tentativas = 5,
): Promise<T> {
  const ocupados = [...existentes];
  for (let tentativa = 1; ; tentativa++) {
    const id = gerarId(nome, ocupados, prefixo);
    try {
      return await criar(id);
    } catch (erro) {
      const jaExiste = erro instanceof Error && /já existe/i.test(erro.message);
      if (!jaExiste || tentativa >= tentativas) throw erro;
      ocupados.push(id);
    }
  }
}
