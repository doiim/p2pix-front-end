import { computed, ref, watch, type Ref } from 'vue';
import { useUser } from '@/composables/useUser';
import { defaultUiToken, openingToken, pickedOn } from '@/model/BuyToken';

/**
 * A buy or sell card's token: the network's opening token until the user picks
 * one. Opening it sends nothing; a swap token quotes only once an amount is
 * typed. A typed amount keeps its unit across a network switch, falling back
 * to the configured token where the new network lacks it.
 */
export const useCardToken = (typed: Readonly<Ref<boolean>>, seed?: string) => {
  const network = useUser().network;
  const picked = ref<string | null>(seed ?? null);

  watch(network, (next, previous) => {
    const current =
      picked.value ?? (typed.value ? openingToken(previous) : null);
    picked.value =
      (current && pickedOn(previous, next, current)) ??
      (typed.value ? defaultUiToken(next) : null);
  });

  return computed({
    get: () => picked.value ?? openingToken(network.value),
    set: (symbol: string) => {
      picked.value = symbol;
    },
  });
};
