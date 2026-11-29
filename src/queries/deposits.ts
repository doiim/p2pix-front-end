import { computed, type Ref } from 'vue';
import { useQuery } from '@tanstack/vue-query';

import type { TokenEnum } from '@/model/NetworkEnum';
import { getNetworksLiquidity } from '@/blockchain/events';
import { queryKeyRoots } from './keys';

/** Deposits offered on every configured network, each read with its own
 * configured token. The selected token stays in the key so a network switch
 * that changes it refetches; the read itself spans all networks. */
export function useNetworkDepositsQuery(token: Ref<TokenEnum>) {
  return useQuery({
    queryKey: computed(() => [...queryKeyRoots.networkDeposits, token.value]),
    queryFn: getNetworksLiquidity,
  });
}
