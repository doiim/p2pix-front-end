<script setup lang="ts">
import { onMounted, reactive } from 'vue';

import { Networks } from '@/config/networks';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { getNetworkImage } from '@/utils/imagesPath';
import {
  clearRpcOverride,
  loadRpcOverride,
  parseRpcUrl,
  readRpcChainId,
  saveRpcOverride,
} from '@/utils/rpcOverride';

type Check = 'checking' | 'ok' | 'wrong-chain' | 'no-answer';
type Row = {
  network: NetworkConfig;
  override: string | null;
  input: string;
  check: Check | null;
  answeredChain: number | null;
  storageError: string | null;
};

const rows = reactive<Row[]>(
  Networks.map((network) => ({
    network,
    override: loadRpcOverride(network.id),
    input: '',
    check: null,
    answeredChain: null,
    storageError: null,
  })),
);

const inputError = (value: string) =>
  value.trim() && !parseRpcUrl(value)
    ? 'Use um endereço https:// (http:// só em localhost).'
    : '';

// The address is read once, when the app starts (src/config/networks.ts):
// a change takes effect on reload.
const save = (row: Row) => {
  const url = parseRpcUrl(row.input);
  if (!url) return;
  row.storageError = null;
  if (!saveRpcOverride(row.network.id, url)) {
    row.storageError = 'Não foi possível salvar o RPC neste navegador.';
    return;
  }
  location.reload();
};

const restore = (row: Row) => {
  row.storageError = null;
  if (!clearRpcOverride(row.network.id)) {
    row.storageError = 'Não foi possível remover o RPC salvo neste navegador.';
    return;
  }
  location.reload();
};

const checkText = (row: Row) => {
  if (row.check === 'checking') return 'Conferindo a rede…';
  if (row.check === 'ok') return 'Responde na rede certa.';
  if (row.check === 'wrong-chain')
    return `Responde outra rede (chain id ${row.answeredChain}). Volte ao padrão ou use um endereço desta rede.`;
  if (row.check === 'no-answer')
    return 'Não respondeu. Se as leituras pararam, volte ao padrão do app.';
  return '';
};

// Only an address already in use is checked: a new one gets no request
// before it is saved.
onMounted(() =>
  rows
    .filter((row) => row.override)
    .forEach(async (row) => {
      row.check = 'checking';
      row.answeredChain = await readRpcChainId(row.override ?? '');
      row.check =
        row.answeredChain === null
          ? 'no-answer'
          : row.answeredChain === row.network.id
            ? 'ok'
            : 'wrong-chain';
    }),
);
</script>

<template>
  <div class="page">
    <div class="flex flex-col items-center gap-4 text-center text-white">
      <h1 class="font-extrabold sm:text-[30px] sm:leading-9 text-2xl">
        RPC próprio
      </h1>
      <p class="max-w-[34rem] font-medium text-base">
        Faça as leituras de cada rede passarem por um nó seu ou de sua
        confiança, em vez do provedor padrão do app. Fica salvo só neste
        navegador.
      </p>
    </div>

    <div class="mx-auto flex w-full max-w-[40rem] flex-col gap-4">
      <section
        v-for="row in rows"
        :key="row.network.id"
        class="flex flex-col gap-3 rounded-lg bg-white p-6 text-gray-900"
      >
        <div class="flex items-center gap-3 border-b border-gray-200 pb-4">
          <img
            :src="getNetworkImage(row.network.name)"
            alt=""
            class="h-6 w-6"
          />
          <h2 class="text-xl font-semibold">{{ row.network.name }}</h2>
        </div>

        <template v-if="row.override">
          <p class="text-sm">
            Usando seu RPC:
            <span class="font-mono break-all">{{ row.override }}</span>
          </p>
          <p
            v-if="row.check"
            class="text-sm"
            :class="
              row.check === 'wrong-chain' || row.check === 'no-answer'
                ? 'text-red-700'
                : 'text-gray-600'
            "
            :role="
              row.check === 'wrong-chain' || row.check === 'no-answer'
                ? 'alert'
                : 'status'
            "
          >
            {{ checkText(row) }}
          </p>
          <button
            type="button"
            class="account-button self-start"
            @click="restore(row)"
          >
            Voltar ao padrão do app
          </button>
        </template>
        <p v-else class="text-sm text-gray-600">
          Usando o padrão do app:
          <span class="font-mono break-all">{{
            row.network.rpcUrls.default.http[0]
          }}</span>
        </p>

        <form class="flex flex-col gap-3" @submit.prevent="save(row)">
          <label :for="`rpc-${row.network.id}`" class="text-sm font-medium">
            {{
              row.override ? 'Trocar por outro endereço' : 'Endereço do seu RPC'
            }}
          </label>
          <input
            :id="`rpc-${row.network.id}`"
            v-model="row.input"
            type="url"
            inputmode="url"
            placeholder="https://…"
            autocomplete="off"
            spellcheck="false"
            class="w-full rounded-lg bg-gray-100 px-4 py-3 font-mono text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:ring-2 focus:ring-amber-400"
            :class="{ 'ring-2 ring-red-700': inputError(row.input) }"
            :aria-invalid="!!inputError(row.input)"
          />
          <p
            v-if="inputError(row.input)"
            class="text-sm text-red-700"
            role="alert"
          >
            {{ inputError(row.input) }}
          </p>
          <p v-if="row.storageError" class="text-sm text-red-700" role="alert">
            {{ row.storageError }}
          </p>
          <button
            type="submit"
            class="account-button self-start"
            :disabled="!parseRpcUrl(row.input)"
          >
            Salvar e recarregar
          </button>
        </form>
      </section>

      <ul class="flex flex-col gap-2 text-sm text-white">
        <li>
          O RPC escolhido vê o que o app lê: seu endereço e seus saldos. As
          assinaturas continuam na sua carteira.
        </li>
        <li>
          O RPC também informa o endereço da conta inteligente e o destino do
          Pix: um RPC desonesto pode mostrar em Depositar um endereço que não é
          seu ou mandar o Pix para outra conta, sem recuperação on-chain.
        </li>
        <li>
          O histórico de transferências do painel usa um método da Alchemy: com
          outro RPC ele pode vir incompleto.
        </li>
        <li>O bundler e o subgraph continuam os do app.</li>
      </ul>
    </div>
  </div>
</template>
