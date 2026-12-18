export const defineRpc = spec => spec;
export const defineSubscription = spec => spec;
export const defineSettings = spec => spec;
export const useSettings = () => ({status:'ready', values:{autoPasteService:false}});
export const useSubscription = () => {};
export const openExternalUrl = async () => {};
const scene = new URLSearchParams(location.search).get('scene') || 'review';
export {scene};
const id = '00000000-0000-4000-8000-000000000001';
const action = 'github-account-check', revision = '0'.repeat(64);
const expiresAt = Date.now()+600000;
const entries = [{secretId:id,name:'GitHub read-only credential',action,revision,method:'GET',url:'https://api.github.com/user',origin:'https://api.github.com',auth:'bearer',credentialIds:[id]}];
const secrets = [
  {secretId:id,name:entries[0].name,actions:[action]},
  {secretId:'00000000-0000-4000-8000-000000000002',name:'Docs search credential',actions:[]},
  {secretId:'00000000-0000-4000-8000-000000000003',name:'GitHub sandbox credential',actions:[]},
  {secretId:'00000000-0000-4000-8000-000000000004',name:'Analytics demo credential',actions:[]},
];
const responses = {
  'bitwarden.catalog': () => ({connected:scene!=='connect',accessible:4,configured:1,secrets,entries}),
  'bitwarden.approvals.list': () => ({approvals:scene==='result'?[{action,secretId:id,expiresAt,used:true,outcome:200}]:[],request:scene==='review'?{id:'00000000-0000-4000-8000-000000000005',action,revision,expiresAt}:null}),
  'bitwarden.authentication.providers': () => ({providers:['google-sheets','gmail','google-drive','google-calendar','google-docs','google-forms','outlook-mail','outlook-calendar','microsoft-onenote','microsoft-word','github','slack','notion','hubspot','linear'],zapierConfigured:true}),
  'bitwarden.authentication.zapier': ({app}) => ({status:'already_connected',service:app}),
};
const calls = Object.fromEntries(Object.entries(responses).map(([name,f]) => [name,async input=>f(input)]));
const unavailable = async () => {throw new Error('Disabled in screenshot fixture');};
export const useRpc = ({name}) => calls[name] ?? unavailable;
