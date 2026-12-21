"use strict";
const {NativeModules,Platform}=require("react-native");
exports.snapshot=(pulse,options)=>{
  if(!__DEV__ || !pulse)return Promise.resolve(null);
  const provider=NativeModules.PulseSecureMetadata;
  if(Platform.OS==="ios")return pulse.keychain(provider,options);
  if(Platform.OS==="android")return pulse.keystore(provider,options);
  return Promise.resolve(null);
};
