<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useUser } from '@/composables/useUser';
import { onClickOutside } from '@vueuse/core';
import { getNetworkImage } from '@/utils/imagesPath';
import { Networks, DEFAULT_NETWORK } from '@/config/networks';
import { useConnection, useDisconnect, useSwitchChain } from '@wagmi/vue';
import { useConnectModal } from '@/wallet/useConnectModal';

import ChevronDown from '@/assets/chevronDown.svg';
import TwitterIcon from '@/assets/twitterIcon.svg';
import LinkedinIcon from '@/assets/linkedinIcon.svg';
import GithubIcon from '@/assets/githubIcon.svg';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { resetAaAccountCache } from '@/blockchain/aa/operations';
import { useWalletAddress } from '@/queries/wallet';
import { shortAddress } from '@/utils/shortAddress';
import { walletErrorMessage } from '@/utils/walletPrompts';
import { setLocale, t } from '@/i18n';

interface MenuOption {
  label: string;
  route?: string;
  action?: () => void;
  showInDesktop?: boolean;
  showInMobile?: boolean;
}

const route = useRoute();
const user = useUser();
const { network } = user;

const menuOpenToggle = ref<boolean>(false);
const infoMenuOpenToggle = ref<boolean>(false);
const currencyMenuOpenToggle = ref<boolean>(false);
const infoMenuRef = ref(null);
const walletAddressRef = ref(null);
const currencyRef = ref(null);

const { open: connectWallet } = useConnectModal();
const connection = useConnection();
const switchChain = useSwitchChain();
const disconnect = useDisconnect();
const walletAddress = useWalletAddress();

watch(connection.chainId, (newChainId) => {
  // The AA cache and the displayed address are bound to the previous chain's
  // runtime; mirror the supported branch so a switch to an unsupported chain
  // doesn't leave stale Kernel context or a misleading address on screen.
  resetAaAccountCache();

  if (newChainId === undefined || !Networks.some((n) => n.id === newChainId)) {
    user.setNetwork(DEFAULT_NETWORK);
    return;
  }
  user.setNetworkById(newChainId);
});

const formatWalletAddress = (): string => {
  const value = walletAddress.value;
  if (!value) throw new Error('Carteira não conectada');
  return shortAddress(value, 5, '...');
};

const disconnectUser = async (): Promise<void> => {
  resetAaAccountCache();
  if (connection.isConnected.value) {
    await disconnect.mutateAsync();
  }
  closeMenu();
};

const closeMenu = (): void => {
  menuOpenToggle.value = false;
};

const networkChange = async (targetNetwork: NetworkConfig): Promise<void> => {
  currencyMenuOpenToggle.value = false;

  if (connection.isConnected.value) {
    try {
      await switchChain.mutateAsync({ chainId: targetNetwork.id });
      user.setNetwork(targetNetwork);
    } catch (error) {
      // Passkey switchChain rejects chains without AA support, so the app
      // network stays put; chains with AA succeed and the chainId watcher
      // resets the AA cache.
      console.error('Error changing network', error);
      user.showToast('error', walletErrorMessage(error, t('nav.switchFailed')));
    }
  } else {
    user.setNetwork(targetNetwork);
  }
};

onClickOutside(walletAddressRef, () => {
  menuOpenToggle.value = false;
});

onClickOutside(currencyRef, () => {
  currencyMenuOpenToggle.value = false;
});

onClickOutside(infoMenuRef, () => {
  infoMenuOpenToggle.value = false;
});

const infoMenuOptions: MenuOption[] = [
  {
    label: t('nav.explore'),
    route: '/explore',
    showInDesktop: true,
    showInMobile: true,
  },
  {
    label: t('nav.faq'),
    route: '/faq',
    showInDesktop: true,
    showInMobile: true,
  },
  {
    label: t('nav.versions'),
    route: '/versions',
    showInDesktop: true,
    showInMobile: true,
  },
  {
    label: t('nav.menu.blog'),
    route: '/blog',
    showInDesktop: true,
    showInMobile: true,
  },
];

const walletMenuOptions: MenuOption[] = [
  {
    label: t('nav.explore'),
    route: '/explore',
    showInDesktop: false,
    showInMobile: true,
  },
  {
    label: t('nav.manageOffers'),
    route: '/manage_bids',
    showInDesktop: true,
    showInMobile: true,
  },
  {
    label: t('nav.trustedBuyers'),
    route: '/allowlist',
    showInDesktop: true,
    showInMobile: true,
  },
  {
    label: t('nav.faq'),
    route: '/faq',
    showInDesktop: false,
    showInMobile: true,
  },
  {
    label: t('nav.versions'),
    route: '/versions',
    showInDesktop: false,
    showInMobile: true,
  },
  {
    label: t('nav.menu.blog'),
    route: '/blog',
    showInDesktop: false,
    showInMobile: true,
  },
  {
    label: t('nav.disconnect'),
    route: '/',
    action: disconnectUser,
    showInDesktop: true,
    showInMobile: true,
  },
];

// Without a wallet the phone has no wallet menu, so its Menu lists the info options.
const mobileMenuOptions = computed(() =>
  (walletAddress.value ? walletMenuOptions : infoMenuOptions).filter(
    (opt) => opt.showInMobile,
  ),
);

const handleMenuOptionClick = (option: MenuOption): void => {
  if (!option.action) {
    closeMenu();
  }
};
</script>

<template>
  <header class="z-20">
    <!-- Forced, so that on `/` it still reaches HomeView, which restarts the
         buy flow; there it replaces the entry, as a browser does for a link
         to the open page. -->
    <RouterLink
      :to="{ name: 'home', force: true, replace: route.name === 'home' }"
      class="default-button flex items-center md:h-auto md:py-2 h-10 py-0"
    >
      <img
        :alt="$t('nav.logoAlt')"
        class="logo hidden md:inline-block"
        width="200"
        height="75"
        src="@/assets/logo.svg?url"
      />
      <img
        :alt="$t('nav.logoAlt')"
        class="logo inline-block md:hidden h-10"
        width="40"
        height="40"
        src="@/assets/logo2.svg?url"
      />
    </RouterLink>

    <div class="flex sm:gap-4 gap-2 items-center">
      <div class="flex flex-col">
        <button
          ref="infoMenuRef"
          class="default-button md:inline-block cursor-pointer"
          :class="{ hidden: walletAddress }"
          @click="[
            (infoMenuOpenToggle = !infoMenuOpenToggle),
            (menuOpenToggle = false),
            (currencyMenuOpenToggle = false),
          ]"
        >
          <h1
            class="topbar-text topbar-link"
            :style="{
              'border-bottom': infoMenuOpenToggle
                ? '2px solid white'
                : '2px solid transparent',
            }"
          >
            {{ $t('nav.menu') }}
          </h1>
        </button>
        <transition name="dropdown">
          <div
            v-show="infoMenuOpenToggle"
            class="mt-10 absolute w-full text-gray-900 hidden md:inline-block"
          >
            <div class="mt-2">
              <div class="bg-white rounded-md z-10 -left-36 w-52">
                <template
                  v-for="(option, index) in infoMenuOptions.filter(
                    (opt) => opt.showInDesktop,
                  )"
                  :key="index"
                >
                  <RouterLink
                    v-if="option.route"
                    :to="option.route"
                    class="menu-button gap-2 px-4 rounded-md cursor-pointer"
                  >
                    <span
                      class="text-gray-900 py-4 text-end font-semibold text-sm whitespace-nowrap"
                    >
                      {{ option.label }}
                    </span>
                  </RouterLink>
                  <div
                    v-else
                    class="menu-button gap-2 px-4 rounded-md cursor-pointer"
                  >
                    <span
                      class="text-gray-900 py-4 text-end font-semibold text-sm"
                    >
                      {{ option.label }}
                    </span>
                  </div>
                  <div
                    v-if="
                      index <
                      infoMenuOptions.filter((opt) => opt.showInDesktop)
                        .length -
                        1
                    "
                    class="w-full flex justify-center"
                  >
                    <hr class="w-4/5" />
                  </div>
                </template>
                <div class="w-full flex justify-center">
                  <hr class="w-4/5" />
                </div>
                <div
                  class="sm:text-center sm:justify-center ml-8 sm:ml-0 gap-2 px-4 rounded-md"
                >
                  <div class="redirect_button flex justify-around">
                    <a href="https://www.twitter.com/doiim">
                      <img
                        alt="Twitter"
                        width="20"
                        height="20"
                        src="@/assets/twitterIcon.svg?url"
                        class="cursor-pointer"
                      />
                    </a>
                    <a href="https://www.linkedin.com/company/doiim/">
                      <img
                        alt="LinkedIn"
                        width="20"
                        height="20"
                        src="@/assets/linkedinIcon.svg?url"
                        class="cursor-pointer"
                        href="https://www.linkedin.com/company/doiim/"
                      />
                    </a>
                    <a href="https://www.github.com/doiim">
                      <img
                        alt="Github"
                        width="20"
                        height="20"
                        src="@/assets/githubIcon.svg?url"
                        class="cursor-pointer"
                      />
                    </a>
                  </div>
                </div>
                <div class="w-full flex justify-center">
                  <hr class="w-4/5" />
                </div>
              </div>
            </div>
          </div>
        </transition>
      </div>
      <div class="flex flex-col relative">
        <div
          ref="currencyRef"
          class="top-bar-info cursor-pointer h-10 group hover:bg-gray-50 transition-all duration-500 ease-in-out"
          :class="{ 'bg-gray-50': currencyMenuOpenToggle }"
          @click="[
            (currencyMenuOpenToggle = !currencyMenuOpenToggle),
            (menuOpenToggle = false),
            (infoMenuOpenToggle = false),
          ]"
        >
          <img
            :alt="$t('nav.networkAlt')"
            :src="getNetworkImage(network.name)"
            height="24"
            width="24"
          />
          <span
            class="default-text hidden sm:inline-block text-gray-50 group-hover:text-gray-900 transition-all duration-500 ease-in-out whitespace-nowrap text-ellipsis overflow-hidden"
            :class="{ '!text-gray-900': currencyMenuOpenToggle }"
          >
            {{ user.network.value.name || $t('nav.invalidNetwork') }}
          </span>
          <div
            class="transition-all duration-500 ease-in-out mt-1"
            :class="{ 'scale-y-[-1]': currencyMenuOpenToggle }"
          >
            <ChevronDown
              viewBox="0 0 16 16"
              class="h-4 w-4 text-white group-hover:text-gray-900"
              :class="{ '!text-gray-900': currencyMenuOpenToggle }"
            />
          </div>
        </div>
        <transition name="dropdown">
          <div
            v-show="currencyMenuOpenToggle"
            class="mt-10 absolute text-gray-900 min-w-max left-0 hidden md:inline-block"
          >
            <div
              class="mt-2 bg-white rounded-md border border-gray-300 drop-shadow-md shadow-md overflow-clip"
            >
              <div
                v-for="network in Networks"
                :key="network.id"
                class="menu-button p-4 gap-2 cursor-pointer hover:bg-gray-200 flex items-center !justify-start whitespace-nowrap transition-colors duration-150 ease-in-out"
                @click="networkChange(network)"
              >
                <img
                  :alt="$t('nav.net.logoAlt', { network: network.name })"
                  width="20"
                  height="20"
                  :src="getNetworkImage(network.name)"
                  class="mr-2 ml-1"
                />
                <span class="text-gray-900 font-semibold text-sm">
                  {{ network.name }}
                </span>
              </div>
              <div class="w-full flex justify-center">
                <hr class="w-4/5" />
              </div>
            </div>
          </div>
        </transition>
      </div>
      <button
        type="button"
        v-if="!walletAddress"
        class="border-amber-500 border-2 sm:rounded !rounded-lg default-button hidden md:inline-block"
        @click="connectWallet()"
      >
        {{ $t('nav.signIn') }}
      </button>
      <button
        type="button"
        v-if="!walletAddress"
        class="border-amber-500 border-2 sm:rounded !rounded-lg default-button inline-block md:hidden h-10"
        @click="connectWallet()"
      >
        {{ $t('nav.signIn') }}
      </button>
      <div v-if="walletAddress" class="account-info">
        <div class="flex flex-col relative">
          <div
            ref="walletAddressRef"
            class="top-bar-info cursor-pointer h-10 group hover:bg-gray-50 transition-all duration-500 ease-in-out"
            :class="{ 'bg-gray-50': menuOpenToggle }"
            @click="[
              (menuOpenToggle = !menuOpenToggle),
              (currencyMenuOpenToggle = false),
              (infoMenuOpenToggle = false),
            ]"
          >
            <img :alt="$t('nav.walletAlt')" src="@/assets/account.svg?url" />
            <span
              class="default-text text-gray-50 group-hover:text-gray-900 transition-all duration-500 ease-in-out truncate text-ellipsis"
              :class="{ '!text-gray-900': menuOpenToggle }"
            >
              {{ formatWalletAddress() }}
            </span>
            <div
              class="transition-all duration-500 ease-in-out mt-1"
              :class="{ 'scale-y-[-1]': menuOpenToggle }"
            >
              <ChevronDown
                viewBox="0 0 16 16"
                class="h-4 w-4 text-white group-hover:text-gray-900"
                :class="{ '!text-gray-900': menuOpenToggle }"
              />
            </div>
          </div>
          <transition name="dropdown">
            <div
              v-show="menuOpenToggle"
              class="mt-10 absolute right-0 min-w-[17rem] text-gray-900 hidden md:inline-block"
            >
              <div class="mt-2">
                <div
                  class="bg-white rounded-lg z-10 border border-gray-300 drop-shadow-md shadow-md overflow-clip py-1"
                >
                  <template
                    v-for="(option, index) in walletMenuOptions.filter(
                      (opt) => opt.showInDesktop,
                    )"
                    :key="index"
                  >
                    <RouterLink
                      v-if="option.route && !option.action"
                      :to="option.route"
                      class="redirect_button menu-button"
                      @click="closeMenu()"
                    >
                      {{ option.label }}
                    </RouterLink>
                    <RouterLink
                      v-else-if="option.route && option.action"
                      :to="option.route"
                      class="redirect_button menu-button"
                      @click="option.action"
                    >
                      {{ option.label }}
                    </RouterLink>
                    <div
                      v-if="
                        index ===
                        walletMenuOptions.filter((opt) => opt.showInDesktop)
                          .length -
                          2
                      "
                      class="w-full flex justify-center"
                    >
                      <hr class="w-4/5 border-gray-200" />
                    </div>
                  </template>
                </div>
              </div>
            </div>
          </transition>
        </div>
      </div>
      <select
        :value="$i18n.locale"
        :aria-label="$t('nav.language')"
        class="h-10 sm:px-2 px-1.5 sm:appearance-auto appearance-none border-amber-500 border-2 sm:rounded rounded-lg bg-transparent text-gray-50 font-semibold sm:text-base text-xs cursor-pointer"
        @change="setLocale(($event.target as HTMLSelectElement).value)"
      >
        <option value="pt-BR" class="text-gray-900">PT</option>
        <option value="en" class="text-gray-900">EN</option>
      </select>
    </div>
    <div
      v-show="menuOpenToggle || infoMenuOpenToggle"
      class="mobile-menu fixed w-4/5 text-gray-900 inline-block md:hidden"
    >
      <div class="pl-4 h-full">
        <div class="bg-white rounded-md z-10 h-full">
          <template v-for="(option, index) in mobileMenuOptions" :key="index">
            <div class="menu-button" @click="handleMenuOptionClick(option)">
              <RouterLink
                v-if="option.route && !option.action"
                :to="option.route"
                class="redirect_button"
              >
                {{ option.label }}
              </RouterLink>
              <RouterLink
                v-else-if="option.route && option.action"
                :to="option.route"
                class="redirect_button"
                @click.stop="option.action"
              >
                {{ option.label }}
              </RouterLink>
            </div>
            <div
              v-if="index < mobileMenuOptions.length - 1"
              class="w-full flex justify-center"
            >
              <hr class="w-4/5" />
            </div>
          </template>
          <div class="w-full flex justify-center">
            <hr class="w-4/5" />
          </div>
          <div class="redirect_button mx-10">
            <a
              href="https://www.twitter.com/doiim/"
              target="_blank"
              rel="noreferrer"
            >
              <TwitterIcon alt="Twitter" width="20" height="20" />
            </a>
            <a
              href="https://www.linkedin.com/company/doiim/"
              target="_blank"
              rel="noreferrer"
            >
              <LinkedinIcon alt="LinkedIn" width="20" height="20" />
            </a>
            <a
              href="https://github.com/doiim/"
              target="_blank"
              rel="noreferrer"
            >
              <GithubIcon alt="Github" width="20" height="20" />
            </a>
          </div>
        </div>
      </div>
    </div>
    <div
      v-show="currencyMenuOpenToggle"
      class="mobile-menu fixed w-4/5 text-gray-900 inline-block md:hidden"
    >
      <div class="pl-4 h-full">
        <div class="bg-white rounded-md z-10 h-full">
          <div
            v-for="network in Networks"
            :key="network.id"
            class="menu-button gap-2 sm:px-4 rounded-md cursor-pointer py-2 px-4"
            @click="networkChange(network)"
          >
            <img
              :alt="$t('nav.net.logoAlt', { network: network.name })"
              width="20"
              height="20"
              :src="getNetworkImage(network.name)"
            />
            <span class="text-gray-900 py-4 text-end font-bold text-sm">
              {{ network.name }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
@reference "tailwindcss";
header {
  @apply flex flex-row justify-between w-full items-center;
}

.default-button {
  @apply sm:px-4 px-3 py-2 rounded text-gray-50 font-semibold sm:text-base text-xs hover:bg-transparent;
}

.topbar-text {
  @apply text-gray-50 font-semibold sm:text-base mt-0.5 transition-all duration-500;
}
.topbar-link {
  @apply mt-0.5 hover:border-b-2 border-b-2 border-transparent hover:!border-white;
}

.account-info {
  @apply flex items-center gap-6;
}

.default-text {
  @apply text-gray-50 font-semibold text-base;
}

.top-bar-info {
  @apply flex justify-between items-center gap-2 px-4 py-2 border-amber-500 border-2 sm:rounded rounded-lg;
}

.redirect_button {
  @apply py-4 px-4 text-gray-900 flex sm:font-semibold font-bold sm:text-base text-sm justify-between;
}

.menu-button {
  @apply flex sm:text-center sm:justify-center hover:bg-gray-100 rounded-lg w-full;
}

a:hover {
  @apply bg-gray-200 rounded;
}

.mobile-menu {
  top: 60px;
  right: 10px;
  left: auto;
  max-height: calc(100vh - 60px);
  overflow-y: auto;
  border-radius: 8px;
  box-shadow:
    0 4px 6px -1px rgba(0, 0, 0, 0.1),
    0 2px 4px -1px rgba(0, 0, 0, 0.06);
}
</style>
