import json,datetime,collections,math,sys
from zoneinfo import ZoneInfo
TZ=ZoneInfo('Europe/Berlin'); YEAR=2026; OWNER=662995601738170389
L=lambda f: json.load(open(f'out/{f}.json'))
v,t,tw,com=L('voice'),L('text'),L('twitch'),L('community')
H={int(k):val for k,val in L('heroes').items()}
lo=datetime.datetime(YEAR,1,1,tzinfo=TZ).timestamp(); hi=datetime.datetime(YEAR+1,1,1,tzinfo=TZ).timestamp()
ms=[m for m in {m['match_id']:m for m in L('matches')}.values() if lo<=m['start_time']<hi and m.get('account_id')==1066648163]
won=lambda m: m['player_team']==m['match_result']
hc=collections.Counter(m['hero_id'] for m in ms); hw=collections.Counter(m['hero_id'] for m in ms if won(m))
heroes=[{'name':H.get(h,f'Held {h}'),'games':n,'winrate':round(100*hw[h]/n)} for h,n in hc.most_common(5) if h in H]
cl=t['conversation_log']
msg_month=cl['messages_by_month']; vmin=v['minutes_by_month']
months=[{'voice_seconds':vmin.get(f'{YEAR}-{i:02d}',0)*60,'messages':msg_month.get(f'{YEAR}-{i:02d}',0)} for i in range(1,13)]
by_hour=[v['minutes_by_hour'].get(str(h),0) for h in range(24)]
wd=v['minutes_by_weekday_iso']; peak_wd=max(range(1,8),key=lambda k: wd.get(str(k),0))-1
pct=lambda rank,n: max(1,math.ceil(100*rank/n))
avatar=lambda u,h: f'https://cdn.discordapp.com/avatars/{u}/{h}.{"gif" if h.startswith("a_") else "png"}?size=256'
ls=v['longest_session']
d={
 'schema':2,'year':YEAR,
 'user':{'name':com['owner']['name'],'avatar_url':avatar(OWNER,com['owner']['avatar'])},
 'discord':{
  'joined_at':'2024-09-29',
  'streak_days':v['longest_voice_streak']['days'],
  'voice':{
   'seconds':v['total_minutes']*60,'sessions':v['sessions'],'top_percent':pct(com['owner_voice_rank'],com['voice_users']),
   'rank':com['owner_voice_rank'],
   'longest':{'seconds':ls['minutes']*60,'date':ls['start'][:10],'channel':ls['channel']},
   'distinct_people':v['distinct_people_met'],
   'buddies':[{'name':b['name'],'avatar_url':b['avatar_url'],'seconds':b['minutes']*60,'sessions':b['shared_sessions']} for b in v['top_buddies']],
   'top_channels':[{'name':c['name'],'seconds':c['minutes']*60} for c in v['top_channels'][:5]],
   'days':v['days_in_voice'],
  },
  'text':{
   'messages':com['owner_messages'],'active_days':t['days_with_messages'],
   'top_percent':pct(com['owner_text_rank'],com['text_users']),'rank':com['owner_text_rank'],
   'top_channels':[{'name':c['name'],'messages':c['messages']} for c in cl['top_channels'][:5]],
   'buddies':[{'name':b['name'],'avatar_url':b['avatar_url'],'conversations':b['shared_conversations']} for b in cl['top_text_buddies'][:5]],
  },
  'rhythm':{'by_hour':by_hour,'peak_hour':max(range(24),key=lambda h:by_hour[h]),'peak_weekday':peak_wd},
  'months':months,
 },
 'twitch':{
  'watch_minutes':tw['viewer']['watch_minutes'],'chat_messages':tw['viewer']['chat_messages'],'channels':tw['viewer']['channels'],
  'top_channels':tw['viewer']['top_channels'][:5],
  'as_streamer':{k:tw['streamer'][k] for k in ['stream_seconds','sessions','peak_viewers','raids_received','raids_sent','unique_chatters','follower_delta','raid_viewers_received']}
   | {'top_chatters':tw['streamer']['top_chatters'],'longest':tw['streamer']['longest_stream']},
 },
 'deadlock':{
  'games':len(ms),'seconds':sum(m['match_duration_s'] or 0 for m in ms),
  'winrate':round(100*sum(map(won,ms))/len(ms)),
  'kills':sum(m['player_kills'] or 0 for m in ms),'deaths':sum(m['player_deaths'] or 0 for m in ms),'assists':sum(m['player_assists'] or 0 for m in ms),
  'distinct_heroes':len(hc),'top_heroes':heroes,
  'rank':{'first':{'rank':'Phantom','date':'2026-06-22'},'best':{'rank':'Eternus','date':'2026-07-30'},'latest':{'rank':'Oracle','date':'2026-12-08'}},
 },
 'community':{
  'voice_seconds':com['voice_seconds'],'messages':com['messages'],'active_members':com['active_members'],
  'new_members':com['members_joined_2026'],
  'stream_hours':tw['community']['stream_hours'],'partners':55,'raids':tw['community']['raids'],
  'twitch_messages':tw['community']['chat_messages'],
  'message':'Wir sind dieses Jahr unglaublich weit gekommen. Aus ein paar Leuten im Voice ist eine Community geworden, die zusammen zockt, streamt, coacht und sich gegenseitig hochzieht. Ich bin auf jeden Einzelnen von euch stolz. Danke, dass du ein Teil davon bist.',
  'signature':'Nani',
 },
}
json.dump(d,open(sys.argv[1],'w'),ensure_ascii=False,indent=1)
print(json.dumps({k:d['deadlock'][k] for k in ['games','winrate','kills','deaths','assists','distinct_heroes']}), d['deadlock']['top_heroes'][:3], d['discord']['rhythm']['peak_hour'], d['discord']['text'])
