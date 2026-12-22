import {start} from '../agent';
import {configureStore} from '@reduxjs/toolkit';
import {createStore} from 'zustand/vanilla';
import {spy} from 'mobx';
import {QueryClient} from '@tanstack/query-core';
import {atom,createStore as createJotaiStore} from 'jotai/vanilla';

const pulse=start({build:'1.0'});
configureStore({reducer:(state=0)=>state, middleware:def=>def().concat(pulse.redux)});
pulse.zustand(createStore(()=>({count:0})));
pulse.mobx(spy);
pulse.query(new QueryClient());
pulse.jotai(createJotaiStore(),atom(0),'count');
pulse.use(({metric})=>metric('Image cache','Hits',42));

pulse.inspectState('Preferences', () => ({theme: 'dark'}));
const settings = pulse.observeStorage({getItemAsync: async (key: string) => key}, {name: 'Settings', area: 'keychain'});
void settings.getItemAsync('theme');

const managed = start();
managed.storage({}, {name: "Metadata", methods: [], previewEntries: () => ({theme: "sample"})});
const limited: import("../agent").Options = {
  appId: "example.cart",
  statePaths: ["Redux.cart.items.#.count"],
  dangerAccess: false,
  allowStatePath: path => !path.includes("billing"),
};
void limited;

const projected = start({
  deviceId: {key: "pulse", store: {getString: () => undefined, set: () => {}}},
  statePaths: {"Redux.cart": ["count"], "Cart.items.#": ["name"]},
});
projected.inspectStorage("Metadata", () => ({theme: "sample"}));
projected.storage({}, {area: "secure", name: "TestStore"});
