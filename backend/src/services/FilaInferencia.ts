type Tarefa<T> = () => Promise<T>;

const fila: Array<() => Promise<void>> = [];
let executando = false;

async function processar(): Promise<void> {
    if (executando) return;
    executando = true;

    while (fila.length > 0) {
        const tarefa = fila.shift()!;
        try {
            await tarefa();
        } catch (erro) {
            console.error('[FILA-INFERENCIA] erro na tarefa:', erro);
        }
    }

    executando = false;
}

export function enfileirarInferencia<T>(tarefa: Tarefa<T>): Promise<T> {
    return new Promise<T>((resolver, rejeitar) => {
        fila.push(async () => {
            try {
                const resultado = await tarefa();
                resolver(resultado);
            } catch (erro) {
                rejeitar(erro);
            }
        });
        void processar();
    });
}