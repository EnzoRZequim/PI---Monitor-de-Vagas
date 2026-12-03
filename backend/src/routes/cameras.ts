
import { Router } from 'express';
import { z } from 'zod';

import {
    criarCamera,
    buscarCamera,
    listarCameras,
    salvarCamera,
    removerCamera
} from '../services/CameraStorage';

import {
    iniciarCameraPorID,
    pararCameraPorID,
    reiniciarCameraPorID,
    limparEstadoCamera,
    statusCamera
} from '../services/CameraManager';

import { buscarMapa } from '../services/MapaStorage';
import { abrirBanco } from '../services/BancoDados';

import {
    ok,
    created,
    updated,
    deleted,
    badRequest,
    notFound,
    conflict,
    internalError,
    sendResponse
} from '../common/ResponseHelper';

import type { Camera } from '../types/Camera';

const router = Router();

const esquemaCamera = z.object({
    ID: z.string().regex(
        /^[a-zA-Z0-9-]+$/,
        'ID da câmera inválido.'
    ),

    Nome: z.string().trim().min(
        1,
        'Nome é obrigatório.'
    ),

    MapaID: z.string().regex(
        /^[a-zA-Z0-9-]+$/,
        'ID do mapa inválido.'
    ),

    BlocoID: z.string().regex(
        /^[a-zA-Z0-9-]+$/,
        'ID do bloco inválido.'
    ).nullable().optional(),

    URL: z.string().url('URL inválida.'),

    IntervaloSegundos: z.number().int().min(1).max(60),

    UsarMascara: z.boolean(),

    OtimizarMovimento: z.boolean(),

    Ativa: z.boolean()
});

function validarUrlVideo(url: string): boolean {
    try {
        const endereco = new URL(url);

        return (
            endereco.protocol === 'http:' ||
            endereco.protocol === 'https:' ||
            endereco.protocol === 'rtsp:'
        );
    } catch {
        return false;
    }
}

type RegistroVinculoCamera = {
    id: string;
    mapa_id: string | null;
    bloco_ativo: number;
    parceiro_ativo: number;
};

function validarVinculoCamera(camera: Camera) {

    // Compatibilidade com câmeras legadas.
    if (camera.BlocoID == null) {
        return null;
    }

    const bloco = abrirBanco().prepare(`
        SELECT
            b.id,
            b.mapa_id,
            b.ativo AS bloco_ativo,
            p.ativo AS parceiro_ativo
        FROM blocos b
        INNER JOIN estacionamentos e
            ON e.id = b.estacionamento_id
        INNER JOIN parceiros p
            ON p.id = e.parceiro_id
        WHERE b.id = ?
    `).get(camera.BlocoID) as
        | RegistroVinculoCamera
        | undefined;

    if (!bloco) {
        return notFound('Bloco não encontrado.');
    }

    if (!bloco.mapa_id) {
        return conflict(
            'O bloco ainda não possui um mapa associado.'
        );
    }

    if (bloco.mapa_id !== camera.MapaID) {
        return conflict(
            'O mapa da câmera deve corresponder ao mapa do bloco.'
        );
    }

    if (camera.Ativa && bloco.bloco_ativo !== 1) {
        return conflict(
            'Não é possível ativar uma câmera de um bloco inativo.'
        );
    }

    if (camera.Ativa && bloco.parceiro_ativo !== 1) {
        return conflict(
            'Não é possível ativar uma câmera de um parceiro inativo.'
        );
    }

    return null;
}

// Listar todas as câmeras
router.get('/', async (_req, res) => {
    try {
        const resumos = await listarCameras();
        const cameras = [];

        for (const resumo of resumos) {
            const camera = await buscarCamera(resumo.ID);

            if (!camera) continue;

            const status = statusCamera(camera.ID);

            cameras.push({
                ...camera,
                Status: status?.Status ?? 'PARADA',
                UltimoErro: status?.UltimoErro,
                UltimaAnalise: status?.UltimaAnalise
            });
        }

        return sendResponse(
            res,
            ok('Câmeras listadas.', cameras)
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao listar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao listar câmeras.'
            )
        );
    }
});

// Buscar uma câmera pelo ID
router.get('/:ID', async (req, res) => {
    try {
        const camera = await buscarCamera(req.params.ID);

        if (!camera) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        const status = statusCamera(camera.ID);

        return sendResponse(
            res,
            ok('Câmera encontrada.', {
                ...camera,
                Status: status?.Status ?? 'PARADA',
                UltimoErro: status?.UltimoErro,
                UltimaAnalise: status?.UltimaAnalise
            })
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao buscar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao buscar câmera.'
            )
        );
    }
});

// Cadastrar uma nova câmera
router.post('/', async (req, res) => {
    try {
        const parsed = esquemaCamera.safeParse(req.body);

        if (!parsed.success) {
            return sendResponse(
                res,
                badRequest(
                    parsed.error.issues[0]?.message ??
                    'Dados inválidos.'
                )
            );
        }

        const dados = parsed.data;

        if (!validarUrlVideo(dados.URL)) {
            return sendResponse(
                res,
                badRequest(
                    'URL inválida. Use http://, https:// ou rtsp://.'
                )
            );
        }

        const mapa = await buscarMapa(dados.MapaID);

        if (!mapa) {
            return sendResponse(
                res,
                notFound('Mapa não encontrado.')
            );
        }

        const existente = await buscarCamera(dados.ID);

        if (existente) {
            return sendResponse(
                res,
                conflict('Já existe uma câmera com este ID.')
            );
        }

        const camera: Camera = {
    ID: dados.ID,
    Nome: dados.Nome,
    MapaID: dados.MapaID,
    BlocoID: dados.BlocoID ?? null,
    URL: dados.URL,
    IntervaloSegundos: dados.IntervaloSegundos,
    UsarMascara: dados.UsarMascara,
    OtimizarMovimento: dados.OtimizarMovimento,
    Ativa: dados.Ativa
};

const erroVinculo = validarVinculoCamera(camera);

if (erroVinculo) {
    return sendResponse(res, erroVinculo);
}

        const criada = await criarCamera(camera);

        if (!criada) {
            return sendResponse(
                res,
                conflict('Já existe uma câmera com este ID.')
            );
        }

        if (camera.Ativa) {
            await iniciarCameraPorID(camera.ID);
        }

        return sendResponse(
            res,
            created('Câmera criada.', camera)
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao criar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao criar câmera.'
            )
        );
    }
});

// Atualizar uma câmera existente
router.put('/:ID', async (req, res) => {
    try {
        const camera = await buscarCamera(req.params.ID);

        if (!camera) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        const parsed = esquemaCamera
            .partial()
            .safeParse(req.body);

        if (!parsed.success) {
            return sendResponse(
                res,
                badRequest(
                    parsed.error.issues[0]?.message ??
                    'Dados inválidos.'
                )
            );
        }

        const dados = parsed.data;

        if (dados.URL && !validarUrlVideo(dados.URL)) {
            return sendResponse(
                res,
                badRequest(
                    'URL inválida. Use http://, https:// ou rtsp://.'
                )
            );
        }

        if (dados.MapaID) {
            const mapa = await buscarMapa(dados.MapaID);

            if (!mapa) {
                return sendResponse(
                    res,
                    notFound('Mapa não encontrado.')
                );
            }
        }

        const atualizada: Camera = {
    ...camera,

    ...(dados.Nome !== undefined && {
        Nome: dados.Nome
    }),

    ...(dados.MapaID !== undefined && {
        MapaID: dados.MapaID
    }),

    ...(dados.BlocoID !== undefined && {
        BlocoID: dados.BlocoID
    }),

    ...(dados.URL !== undefined && {
        URL: dados.URL
    }),

    ...(dados.IntervaloSegundos !== undefined && {
        IntervaloSegundos: dados.IntervaloSegundos
    }),

    ...(dados.UsarMascara !== undefined && {
        UsarMascara: dados.UsarMascara
    }),

    ...(dados.OtimizarMovimento !== undefined && {
        OtimizarMovimento: dados.OtimizarMovimento
    }),

    ...(dados.Ativa !== undefined && {
        Ativa: dados.Ativa
    })
};

const erroVinculo = validarVinculoCamera(atualizada);

if (erroVinculo) {
    return sendResponse(res, erroVinculo);
}

        await salvarCamera(atualizada);

        // Verifica se alguma configuração de
        // monitoramento foi modificada.
        const configuracaoAlterada =
    atualizada.BlocoID !== camera.BlocoID ||
    atualizada.MapaID !== camera.MapaID ||
    atualizada.URL !== camera.URL ||
    atualizada.IntervaloSegundos !== camera.IntervaloSegundos ||
    atualizada.UsarMascara !== camera.UsarMascara ||
    atualizada.OtimizarMovimento !== camera.OtimizarMovimento;

        // Interrompe o monitoramento caso a câmera
        // esteja desativada.
        if (!atualizada.Ativa) {
            await pararCameraPorID(atualizada.ID);

        // Reinicia a sessão quando a câmera for ativada
        // ou suas configurações forem modificadas.
        } else if (
            dados.Ativa === true ||
            configuracaoAlterada
        ) {
            await reiniciarCameraPorID(atualizada.ID);
        }

        return sendResponse(
            res,
            updated('Câmera atualizada.', atualizada)
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao atualizar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao atualizar câmera.'
            )
        );
    }
});

// Excluir uma câmera
router.delete('/:ID', async (req, res) => {
    try {
        const ID = req.params.ID;

        // Interrompe o monitoramento antes de excluir
        // o registro da câmera do banco de dados.
        const parada = await pararCameraPorID(ID);

        if (!parada) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        // Remove a câmera do SQLite.
        const removida = await removerCamera(ID);

        if (!removida) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        // Remove o estado e eventuais sessões
        // remanescentes da memória.
        limparEstadoCamera(ID);

        return sendResponse(
            res,
            deleted('Câmera removida.')
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao remover:',
            erro.message
        );

        return sendResponse(
            res,
            internalError('Erro ao remover câmera.')
        );
    }
});

// Iniciar o monitoramento
router.post('/:ID/iniciar', async (req, res) => {
    try {
        const iniciada = await iniciarCameraPorID(
            req.params.ID
        );

        if (!iniciada) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        return sendResponse(
            res,
            ok('Câmera iniciada.')
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao iniciar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao iniciar câmera.'
            )
        );
    }
});

// Parar o monitoramento
router.post('/:ID/parar', async (req, res) => {
    try {
        const parada = await pararCameraPorID(
            req.params.ID
        );

        if (!parada) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        return sendResponse(
            res,
            ok('Câmera parada.')
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao parar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao parar câmera.'
            )
        );
    }
});

// Reiniciar o monitoramento
router.post('/:ID/reiniciar', async (req, res) => {
    try {
        const reiniciada = await reiniciarCameraPorID(
            req.params.ID
        );

        if (!reiniciada) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        return sendResponse(
            res,
            ok('Câmera reiniciada.')
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao reiniciar:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao reiniciar câmera.'
            )
        );
    }
});

// Consultar o status do monitoramento
router.get('/:ID/status', async (req, res) => {
    try {
        const camera = await buscarCamera(req.params.ID);

        if (!camera) {
            return sendResponse(
                res,
                notFound('Câmera não encontrada.')
            );
        }

        const status = statusCamera(camera.ID);

        return sendResponse(
            res,
            ok('Status da câmera.', {
                ...camera,
                Status: status?.Status ?? 'PARADA',
                UltimoErro: status?.UltimoErro,
                UltimaAnalise: status?.UltimaAnalise
            })
        );

    } catch (erro: any) {
        console.error(
            '[CAMERAS] erro ao buscar status:',
            erro.message
        );

        return sendResponse(
            res,
            internalError(
                erro.message || 'Erro ao buscar status.'
            )
        );
    }
});

export { router as camerasRouter };
