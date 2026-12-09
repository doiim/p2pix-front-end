<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Address, ChainContract, Hex } from 'viem';
import { useUser } from '@/composables/useUser';
import { useWalletAddress } from '@/queries/wallet';
import { findAllowlistProof, readAllowlistRoot } from '@/blockchain/allowlist';
import { shortHex, verifyAllowlistProof } from '@/utils/allowlist';
import { shortAddress } from '@/utils/shortAddress';
import { formatTokens } from '@/utils/reputation';
import ChevronDown from '@/assets/chevronDown.svg';
import ValidIcon from '@/assets/validIcon.svg';

const props = defineProps<{
  seller: string;
  networkName: string;
  limitTokens: bigint | null;
}>();
defineEmits<{ ignore: [] }>();

const user = useUser();
const buyer = useWalletAddress();
const details = ref(false);
const tag = ref<'how' | 'check' | null>(null);
const toggle = (next: 'how' | 'check') =>
  (tag.value = tag.value === next ? null : next);

const contract = computed(
  () => (user.network.value.contracts?.p2pix as ChainContract).address,
);

// Read only when "Verificação" is opened. The root and the proof are two reads
// and can disagree while the seller rotates the list, so the result shown is
// the check itself, run here with the contract's own steps.
const evidence = ref<{ root: Hex; proof: Hex[]; verified: boolean } | null>(
  null,
);
const evidenceFailed = ref(false);
const readEvidence = async () => {
  const me = buyer.value;
  if (!me) return;
  const seller = props.seller as Address;
  evidenceFailed.value = false;
  const read = await Promise.all([
    readAllowlistRoot(seller),
    findAllowlistProof(seller, me),
  ]).catch((cause: unknown) => {
    console.error('[allowlist] evidence read failed', cause);
    return null;
  });
  evidenceFailed.value = read === null;
  if (read) {
    evidence.value = {
      root: read[0],
      proof: read[1],
      verified: verifyAllowlistProof(read[0], read[1], me),
    };
  }
};
watch(
  () => tag.value === 'check' && !evidence.value,
  (needed) => {
    if (needed) void readEvidence();
  },
);
</script>

<template>
  <div class="flex w-full flex-col gap-2">
    <div
      class="flex w-full flex-col gap-2 rounded-lg bg-white sm:px-6 px-4 py-4"
    >
      <div class="flex items-start gap-3">
        <ValidIcon class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="m-0 break-words text-sm font-semibold text-gray-900">
            {{
              $t('rep.banner.title', { seller: shortAddress(seller, 6, '…') })
            }}
          </p>
          <p class="m-0 text-sm text-gray-500">
            {{ $t('rep.banner.subtitleStart', { networkName }) }}
            {{
              limitTokens === null
                ? $t('rep.banner.subtitleNoLimit')
                : $t('rep.banner.subtitleWithLimit', {
                    limit: formatTokens(limitTokens),
                  })
            }}
          </p>
        </div>
        <button
          type="button"
          class="flex min-h-11 shrink-0 items-center gap-1 text-sm font-medium text-gray-900 cursor-pointer"
          :aria-expanded="details"
          @click="details = !details"
        >
          {{ $t('rep.banner.details') }}
          <ChevronDown
            class="h-3 w-3 transition-transform"
            :class="{ 'scale-y-[-1]': details }"
          />
        </button>
      </div>
      <div v-if="details" class="flex flex-col gap-3">
        <div class="flex gap-6">
          <button
            type="button"
            class="flex min-h-11 items-center gap-1 text-sm font-semibold text-gray-900 cursor-pointer"
            :aria-expanded="tag === 'how'"
            @click="toggle('how')"
          >
            {{ $t('rep.banner.howTab') }}
            <ChevronDown
              class="h-3 w-3 transition-transform"
              :class="{ 'scale-y-[-1]': tag === 'how' }"
            />
          </button>
          <button
            type="button"
            class="flex min-h-11 items-center gap-1 text-sm font-semibold text-gray-900 cursor-pointer"
            :aria-expanded="tag === 'check'"
            @click="toggle('check')"
          >
            {{ $t('rep.banner.checkTab') }}
            <ChevronDown
              class="h-3 w-3 transition-transform"
              :class="{ 'scale-y-[-1]': tag === 'check' }"
            />
          </button>
        </div>

        <div
          v-if="tag === 'how'"
          class="m-0 flex flex-col gap-2 rounded-lg bg-gray-100 p-3 text-sm text-gray-900 sm:p-4"
        >
          <p class="m-0">
            {{ $t('rep.banner.how.list') }}
          </p>
          <p class="m-0">
            {{ $t('rep.banner.how.scope', { networkName }) }}
          </p>
          <p class="m-0">
            {{ $t('rep.banner.how.rotated') }}
          </p>
          <p class="m-0">{{ $t('rep.banner.how.public') }}</p>
          <p class="m-0">
            {{ $t('rep.banner.how.directBefore') }}
            <span class="font-mono">lock()</span>
            {{ $t('rep.banner.how.directAfter') }}
          </p>
        </div>

        <dl
          v-if="tag === 'check'"
          class="m-0 flex flex-col gap-2 rounded-lg bg-gray-100 p-3 text-sm sm:p-4"
        >
          <div>
            <dt class="text-gray-500">{{ $t('rep.banner.check.network') }}</dt>
            <dd class="m-0 text-gray-900">{{ networkName }}</dd>
          </div>
          <div>
            <dt class="text-gray-500">{{ $t('rep.banner.check.contract') }}</dt>
            <dd class="m-0 font-mono text-gray-900">
              {{
                $t('rep.banner.check.contractValue', {
                  contract: shortHex(contract),
                })
              }}
            </dd>
          </div>
          <div>
            <dt class="text-gray-500">{{ $t('rep.banner.check.read') }}</dt>
            <dd class="m-0 font-mono text-gray-900">
              sellerAllowList({{ shortHex(seller) }})
            </dd>
          </div>
          <div>
            <dt class="text-gray-500">{{ $t('rep.banner.check.root') }}</dt>
            <dd class="m-0 font-mono text-gray-900">
              {{
                evidence
                  ? shortHex(evidence.root)
                  : evidenceFailed
                    ? $t('rep.banner.check.notRead')
                    : $t('rep.banner.check.reading')
              }}
            </dd>
          </div>
          <div>
            <dt class="text-gray-500">{{ $t('rep.banner.check.leaf') }}</dt>
            <dd class="m-0 text-gray-900">
              <span class="font-mono">{{ shortHex(buyer ?? '') }}</span>
              {{ $t('rep.banner.check.leafValue') }}
            </dd>
          </div>
          <div>
            <dt class="text-gray-500">{{ $t('rep.banner.check.proof') }}</dt>
            <dd v-if="evidence?.proof.length" class="m-0 text-gray-900">
              <ol class="m-0 list-decimal pl-5 font-mono">
                <li v-for="item in evidence.proof" :key="item">
                  {{ shortHex(item) }}
                </li>
              </ol>
            </dd>
            <dd v-else class="m-0 text-gray-900">
              {{
                evidence
                  ? $t('rep.banner.check.noProof')
                  : evidenceFailed
                    ? $t('rep.banner.check.notRead')
                    : $t('rep.banner.check.reading')
              }}
            </dd>
          </div>
          <div v-if="evidence">
            <dt class="text-gray-500">{{ $t('rep.banner.check.result') }}</dt>
            <dd
              v-if="evidence.verified"
              class="m-0 flex items-center gap-1 text-gray-900"
            >
              <ValidIcon class="h-4 w-4" aria-hidden="true" />
              {{ $t('rep.banner.check.ok') }}
            </dd>
            <dd v-else class="m-0 font-semibold text-red-700">
              {{ $t('rep.banner.check.bad') }}
            </dd>
          </div>
          <div v-else-if="evidenceFailed" role="alert">
            <dt class="text-gray-500">{{ $t('rep.banner.check.result') }}</dt>
            <dd class="m-0 flex flex-wrap items-center gap-2 text-gray-900">
              {{ $t('rep.banner.check.readError') }}
              <button
                type="button"
                class="font-semibold underline cursor-pointer"
                @click="readEvidence"
              >
                {{ $t('rep.banner.check.retry') }}
              </button>
            </dd>
          </div>
          <p class="m-0 text-gray-600">
            {{ $t('rep.banner.check.footer') }}
          </p>
        </dl>
      </div>
    </div>
    <button
      type="button"
      class="min-h-11 self-end px-1 text-sm font-semibold text-white cursor-pointer hover:opacity-80"
      @click="$emit('ignore')"
    >
      {{ $t('rep.banner.ignore') }}
    </button>
  </div>
</template>
