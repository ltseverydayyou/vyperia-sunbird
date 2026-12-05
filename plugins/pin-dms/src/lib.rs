use std::{cell::{Cell, RefCell}, collections::BTreeMap};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use exports::sunbird::plugin::ui_handler::Event;
use sunbird::plugin::{discord, host, storage, types::{Icon, Place}, ui::{self, Align, Button, ButtonStyle, Choice, Component, Image, Input, InputStyle, Mounted, Node, Shortcut, Space, Stack, Text, TextStyle, Scroll, Panel, PanelButton, UserPanel}};
use sunbird_sdk::Slot;

const PIN: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 5 5-4 2-3 5-5 1-3-3 1-5 5-3 2-4z"/><path d="m9 15-6 6"/></svg>"#;

#[derive(sunbird_sdk::Settings)]
struct Options {
    #[setting(key="rail",title="Pinned DMs button under Home",default=true)]
    rail: bool,
    #[setting(key="account",title="Pinned DMs button in account row",default=true)]
    account: bool,
    #[setting(key="header",title="Pin current DM in chat header",default=true)]
    header: bool,
    #[setting(key="shortcut",title="Ctrl+Shift+P shortcut",default=true)]
    shortcut: bool,
    #[setting(key="recent",title="Sort by recent messages",default=false)]
    recent: bool,
    #[setting(key="categoryRail",title="Category shortcuts under Home",description="Show individual category buttons in the server rail",default=false)]
    category_rail: bool,
    #[setting(key="sidebar",title="Show categories in the DM sidebar",description="Uses the native list extension when available, or a panel above the account row on standard Sunbird",default=true)]
    sidebar: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct Pin {
    id: String,
    name: String,
    #[serde(default)]
    group: String,
    #[serde(default)]
    last: String,
    #[serde(default)]
    avatar: String,
    #[serde(default)]
    search: String,
}

#[derive(Default, Serialize, Deserialize)]
struct State {
    #[serde(default)]
    groups: Vec<String>,
    #[serde(default)]
    pins: Vec<Pin>,
    #[serde(default)]
    styles: BTreeMap<String, CatStyle>,
}

#[derive(Default, Serialize, Deserialize)]
struct CatStyle { #[serde(default)] color: Option<u32>, #[serde(default)] collapsed: bool }

thread_local! {
    static MOUNTS: RefCell<Vec<Mounted>> = const { RefCell::new(Vec::new()) };
    static BUSY: Cell<bool> = const { Cell::new(false) };
    static FORM: RefCell<Option<Form>> = const { RefCell::new(None) };
    static PAGE: RefCell<Option<Manager>> = const { RefCell::new(None) };
    static PICKER: RefCell<Option<Picker>> = const { RefCell::new(None) };
    static NEXT: Cell<u32> = const { Cell::new(1000) };
    static SIDE_MOUNTS: RefCell<Vec<Mounted>> = const { RefCell::new(Vec::new()) };
    static SIDE_PANELS: RefCell<Vec<UserPanel>> = const { RefCell::new(Vec::new()) };
    static SIDE_ACTIONS: RefCell<BTreeMap<u32,SideAct>> = RefCell::new(BTreeMap::new());
    static SIDE_UID: Cell<Option<u64>> = const { Cell::new(None) };
}

enum FormAction { Create, Pin(Pin), Move(String), Rename(String) }
struct Form { uid: u64, action: FormAction, name: String, _mount: Mounted }
enum GroupChoice { Existing(String), New }

fn close_form(){ FORM.set(None); }
fn category_form(uid:u64, action:FormAction)->Result<(),String>{
    if FORM.with_borrow(Option::is_some){return Ok(());}
    close_manager();
    let (title,initial,description,submit)=match &action {
        FormAction::Rename(old)=>("Rename category",old.clone(),"Choose a new name for this category.","Save"),
        FormAction::Pin(_)=>("New category",String::new(),"Create a category and pin this conversation to it.","Create & pin"),
        FormAction::Move(_)=>("New category",String::new(),"Create a category and move this conversation to it.","Create & move"),
        FormAction::Create=>("New category",String::new(),"Organize your pinned conversations with a category.","Create category"),
    };
    let root=Node::create(100,&Component::Column(Stack{gap:Space::Md,align:Align::Stretch,wrap:false}))?;
    root.insert(&Node::create(101,&Component::Text(Text{value:description.into(),style:TextStyle::Muted,color:None}))?,None);
    root.insert(&Node::create(102,&Component::Text(Text{value:"Category name".into(),style:TextStyle::Label,color:None}))?,None);
    root.insert(&Node::create(103,&Component::Input(Input{initial:initial.clone(),placeholder:"e.g. Friends".into(),style:InputStyle::Plain,multiline:false}))?,None);
    let row=Node::create(104,&Component::Row(Stack{gap:Space::Sm,align:Align::End,wrap:true}))?;
    row.insert(&Node::create(105,&Component::Button(Button{label:"Cancel".into(),icon:None,style:ButtonStyle::Secondary,active:false,disabled:false}))?,None);
    row.insert(&Node::create(106,&Component::Button(Button{label:submit.into(),icon:None,style:ButtonStyle::Primary,active:false,disabled:false}))?,None);
    root.insert(&row,None);
    let mount=ui::open_page(title,&root).map_err(|e|e.name().to_owned())?;
    FORM.set(Some(Form{uid,action,name:initial,_mount:mount}));Ok(())
}
fn submit_form()->Result<(),String>{
    let result=FORM.with_borrow(|f|->Result<bool,String>{
        let Some(f)=f else{return Ok(false);};
        let name=clean(&f.name);
        if name.is_empty(){return Err("Enter a category name".into());}
        if name.eq_ignore_ascii_case("Uncategorized"){return Err("Uncategorized is reserved".into());}
        if host::current_user()!=Some(f.uid){return Err("Account changed".into());}
        let mut s=load(f.uid);
        let old=match &f.action{FormAction::Rename(old)=>Some(old.as_str()),_=>None};
        if s.groups.iter().any(|g|Some(g.as_str())!=old&&g.eq_ignore_ascii_case(&name)){return Err("Category already exists".into());}
        if let Some(old)=old{
            let i=s.groups.iter().position(|g|g==old).ok_or("Category no longer exists")?;
            s.groups[i]=name.clone();
            if let Some(style)=s.styles.remove(old){s.styles.insert(name.clone(),style);}
            for p in &mut s.pins{if p.group==old{p.group=name.clone();}}
        }else{
            if s.groups.len()>=40{return Err("Category limit reached".into());}
            s.groups.push(name.clone());
            match &f.action{
                FormAction::Pin(p)=>{
                    if s.pins.len()>=300{return Err("Pin limit reached".into());}
                    if s.pins.iter().any(|v|v.id==p.id){return Err("DM is already pinned".into());}
                    let mut p=p.clone();p.group=name.clone();s.pins.insert(0,p);
                },
                FormAction::Move(id)=>{
                    let p=s.pins.iter_mut().find(|p|&p.id==id).ok_or("Pin no longer exists")?;
                    p.group=name.clone();
                },
                _=>{}
            }
        }
        save(f.uid,&s)?; Ok(true)
    })?;
    if result{close_form();show_manager()?;ui::toast("Category saved");}
    Ok(())
}
fn clean(s: &str) -> String {
    s.replace(['\r','\n','\t'], " ").trim().chars().take(100).collect()
}
fn valid(s: &str) -> bool { s.len() >= 15 && s.len() <= 22 && s.bytes().all(|b| b.is_ascii_digit()) }
fn key(uid: u64) -> String { format!("pins:{uid}") }
fn load(uid: u64) -> State {
    let mut s: State = storage::get(&key(uid)).and_then(|v|serde_json::from_str(&v).ok()).unwrap_or_default();
    s.groups.retain(|g| !g.is_empty());
    s.pins.retain(|p| valid(&p.id));
    s.styles.retain(|g,_|g.is_empty()||s.groups.contains(g));
    s
}
fn save(uid: u64, s: &State) -> Result<(), String> {
    if host::current_user() != Some(uid) { return Err("Account changed".into()); }
    storage::set(&key(uid), &serde_json::to_string(s).map_err(|e|e.to_string())?).map_err(|e|e.name().to_owned())?;
    if Options::load().category_rail {sync(Options::load());}else{refresh_sidebar();}
    Ok(())
}
fn text(v: &Value, k: &str) -> String { v.get(k).and_then(Value::as_str).unwrap_or("").to_owned() }
fn dm(v: &Value, uid: u64) -> Option<Pin> {
    let ty=v.get("type")?.as_u64()?;
    let id=text(v,"id");
    if !matches!(ty,1|3) || !valid(&id) {return None;}
    let mut name=clean(&text(v,"name"));
    if name.is_empty() || ty==1 {
        let own=uid.to_string();
        let names=v.get("recipients").and_then(Value::as_array).into_iter().flatten().filter(|u|text(u,"id")!=own).map(|u| {
            let n=clean(&text(u,"global_name")); if n.is_empty(){clean(&text(u,"username"))}else{n}
        }).filter(|n|!n.is_empty()).collect::<Vec<_>>();
        if !names.is_empty(){name=clean(&names.join(", "));}
    }
    if name.is_empty(){name=if ty==3{"Group DM"}else{"Direct message"}.into();}
    let recipients=v.get("recipients").and_then(Value::as_array).into_iter().flatten().filter(|u|text(u,"id")!=uid.to_string()).collect::<Vec<_>>();
    let search=recipients.iter().flat_map(|u|[text(u,"username"),text(u,"global_name"),text(u,"id")]).collect::<Vec<_>>().join(" ");
    let avatar=if ty==3 {
        let hash=text(v,"icon");
        if hash.is_empty(){default_avatar(&id)}else{format!("https://cdn.discordapp.com/channel-icons/{id}/{hash}.png?size=64")}
    } else if let Some(user)=recipients.first(){
        let user_id=text(user,"id");let hash=text(user,"avatar");
        if hash.is_empty(){
            let disc=text(user,"discriminator").parse::<u64>().unwrap_or(0);
            if disc==0{default_avatar(&user_id)}else{format!("https://cdn.discordapp.com/embed/avatars/{}.png",disc%5)}
        }else{format!("https://cdn.discordapp.com/avatars/{user_id}/{hash}.png?size=64")}
    }else{default_avatar(&id)};
    Some(Pin{id,name,group:String::new(),last:text(v,"last_message_id"),avatar,search})
}
fn default_avatar(id:&str)->String{
    let index=(id.parse::<u64>().unwrap_or_default()>>22)%6;
    format!("https://cdn.discordapp.com/embed/avatars/{index}.png")
}
async fn get(path: &str) -> Result<Value,String> {
    let res=discord::get(path.to_owned()).await.map_err(|e| e.name().to_owned())?;
    if !(200..300).contains(&res.status){return Err(format!("Discord HTTP {}",res.status));}
    serde_json::from_str(&res.body).map_err(|e|e.to_string())
}
async fn pick(title: &str, labels: Vec<String>) -> Option<usize> {
    let opts=labels.into_iter().map(|label|Choice{label,icon:None,danger:false}).collect::<Vec<_>>();
    ui::choose(Some(title.to_owned()),None,opts).await.map(|i|i as usize)
}
async fn confirm(title: &str, msg: &str, action: &str) -> bool {
    ui::choose(Some(title.to_owned()),Some(msg.to_owned()),vec![Choice{label:action.into(),icon:None,danger:true},Choice{label:"Cancel".into(),icon:None,danger:false}]).await==Some(0)
}
fn button(label:&str, icon:bool, active:bool) -> Component {
    Component::Button(Button{label:label.into(),icon:if icon{Some(if matches!(host::running_on(), sunbird::plugin::types::Platform::Android | sunbird::plugin::types::Platform::Ios){Icon::Mana("Pin".into())}else{Icon::Svg(PIN.into())})}else{None},style:if icon{ButtonStyle::Icon}else{ButtonStyle::Secondary},active,disabled:false})
}
fn mount_btn(tag:u32, slot:Slot,label:&str,icon:bool) {
    match Node::create(tag,&button(label,icon,false)).and_then(|node|ui::mount(slot.name(),&node)){
        Ok(m)=>MOUNTS.with_borrow_mut(|v|v.push(m)),
        Err(e)=>sunbird::plugin::log::write(sunbird::plugin::log::Level::Warn,&format!("{label}: {}",e.name())),
    }
}
fn sync(o: Options){
    MOUNTS.with_borrow_mut(Vec::clear);
    if matches!(host::running_on(), sunbird::plugin::types::Platform::Android | sunbird::plugin::types::Platform::Ios) {
        mount_btn(1,Slot::HeaderActions,"Pinned DMs",true);
        if o.header{mount_btn(2,Slot::ComposerActions,"Pin current DM",true);}
        return;
    }
    if o.rail{mount_btn(1,Slot::ServerList,"Pinned DMs",false);}
    if o.account{mount_btn(1,Slot::AccountActions,"Pinned DMs",true);}
    if o.header{mount_btn(2,Slot::HeaderActions,"Pin / manage current DM",true);}
    if o.category_rail {if let Some(uid)=host::current_user(){let s=load(uid);for (i,g) in s.groups.iter().take(15).enumerate(){mount_btn(400+i as u32,Slot::ServerList,&format!("{} ({})",g,s.pins.iter().filter(|p|&p.group==g).count()),false);}}}
    if o.shortcut {
        if let Ok(m)=ui::add_shortcut(1,&Shortcut{key:"P".into(),ctrl:true,shift:true,alt:false}){MOUNTS.with_borrow_mut(|v|v.push(m));}
    }
    refresh_sidebar();
}
#[derive(Clone)]
enum SideAct { Manager, Group(String), Toggle(String), Open(String) }
fn side_tag(action:SideAct)->u32 {
    let tag=next_tag();
    SIDE_ACTIONS.with_borrow_mut(|a|{a.insert(tag,action);});
    tag
}
fn clear_sidebar(){
    SIDE_MOUNTS.with_borrow_mut(Vec::clear);
    SIDE_PANELS.with_borrow_mut(Vec::clear);
    SIDE_ACTIONS.with_borrow_mut(BTreeMap::clear);
}
fn side_button(label:&str,header:bool,action:SideAct)->Result<(),String>{
    let tag=side_tag(action);
    let node=Node::create(tag,&Component::Button(Button{label:label.into(),icon:None,style:ButtonStyle::Ghost,active:header,disabled:false}))?;
    let mounted=ui::mount("dm-list",&node).map_err(|e|e.name().to_owned())?;
    SIDE_MOUNTS.with_borrow_mut(|v|v.push(mounted));
    Ok(())
}
fn rows<'a>(s:&'a State,g:&str,recent_sort:bool)->Vec<&'a Pin>{
    let mut pins=s.pins.iter().filter(|p|p.group==g).collect::<Vec<_>>();
    if recent_sort{pins.sort_by_key(|p|std::cmp::Reverse(recent(p)));}
    pins
}
fn panel_button(label:&str,action:SideAct)->PanelButton {
    PanelButton{tag:side_tag(action),label:label.into(),icon:None,active:false}
}
fn short(s:&str,n:usize)->String {
    if s.chars().count()<=n{return s.to_owned();}
    format!("{}…",s.chars().take(n.saturating_sub(1)).collect::<String>())
}
fn native_row_mount(label:&str,header:bool,action:SideAct)->Result<(),String>{
    let tag=side_tag(action);
    let node=Node::create(tag,&Component::Button(Button{label:label.into(),icon:None,style:ButtonStyle::Ghost,active:header,disabled:false}))?;
    let mounted=ui::mount("dm-list-native",&node).map_err(|e|e.name().to_owned())?;
    SIDE_MOUNTS.with_borrow_mut(|v|v.push(mounted));
    Ok(())
}
fn native_cards(s:&State,o:&Options)->Result<(),String>{
    native_row_mount("m:Pinned DMs  +",false,SideAct::Manager)?;
    let mut groups=s.groups.clone();
    if s.pins.iter().any(|p|p.group.is_empty()){groups.push(String::new());}
    for g in groups{
        let pins=rows(s,&g,o.recent);
        let collapsed=s.styles.get(&g).is_some_and(|s|s.collapsed);
        let title=if g.is_empty(){"Uncategorized"}else{&g};
        let mark=if collapsed{"▸"}else{"▾"};
        let color=s.styles.get(&g).and_then(|style|style.color);
        let prefix=color.map(|rgb|format!("#{:06X}:",rgb&0xFFFFFF)).unwrap_or_default();
        native_row_mount(&format!("g{}:{prefix}{mark} {} ({})",if collapsed{1}else{0},title,pins.len()),false,SideAct::Toggle(g.clone()))?;
        for p in pins{
            native_row_mount(&format!("p:{}",p.id),false,SideAct::Open(p.id.clone()))?;
        }
    }
    Ok(())
}
fn native_sidebar(s:&State,o:&Options)->Result<(),String>{
    side_button("Pinned DMs  +",true,SideAct::Manager)?;
    let mut groups=s.groups.clone();
    if s.pins.iter().any(|p|p.group.is_empty()){groups.push(String::new());}
    let mut remaining=30usize;
    for g in groups.iter().take(12){
        if remaining==0{break;}
        let pins=rows(s,g,o.recent);
        let collapsed=s.styles.get(g).is_some_and(|s|s.collapsed);
        let title=if g.is_empty(){"Uncategorized"}else{g};
        let mark=if collapsed{"▸"}else{"▾"};
        side_button(&format!("{mark} {} ({})",short(title,30),pins.len()),true,SideAct::Toggle(g.clone()))?;
        remaining-=1;
        if !collapsed {
            for p in pins.iter().take(remaining.min(8)){
                side_button(&format!("    {}",short(&p.name,31)),false,SideAct::Open(p.id.clone()))?;
                remaining-=1;
            }
            if pins.len()>8&&remaining>0{side_button("    View more",false,SideAct::Group(g.clone()))?;remaining-=1;}
        }
    }
    Ok(())
}
fn fallback_sidebar(s:&State,o:&Options){
    let mut groups=s.groups.clone();
    if s.pins.iter().any(|p|p.group.is_empty()){groups.push(String::new());}
    if groups.is_empty(){
        let panel=Panel{image:None,title:"Pinned DMs".into(),subtitle:"Create a category to get started.".into(),progress:None,buttons:vec![panel_button("Manage",SideAct::Manager)]};
        if let Ok(m)=ui::add_user_panel(Some(&panel)){SIDE_PANELS.with_borrow_mut(|v|v.push(m));}
        return;
    }
    for g in groups.iter().take(3){
        let pins=rows(s,g,o.recent);
        let collapsed=s.styles.get(g).is_some_and(|v|v.collapsed);
        let title=if g.is_empty(){"Uncategorized"}else{g};
        let subtitle=if collapsed{"Collapsed".into()}else if pins.is_empty(){"No pinned conversations".into()}else{pins.iter().take(3).map(|p|short(&p.name,30)).collect::<Vec<_>>().join("\n")};
        let mut buttons=Vec::new();
        if !collapsed && pins.len()==1{buttons.push(panel_button("Open",SideAct::Open(pins[0].id.clone())));}
        else if !collapsed && !pins.is_empty(){buttons.push(panel_button("Open",SideAct::Group(g.clone())));}
        buttons.push(panel_button(if collapsed{"Expand"}else{"Collapse"},SideAct::Toggle(g.clone())));
        buttons.push(panel_button("Manage",SideAct::Group(g.clone())));
        let panel=Panel{image:None,title:format!("{} ({})",short(title,28),pins.len()),subtitle,progress:None,buttons};
        if let Ok(m)=ui::add_user_panel(Some(&panel)){SIDE_PANELS.with_borrow_mut(|v|v.push(m));}
    }
}
fn refresh_sidebar(){
    clear_sidebar();
    let uid=host::current_user();
    SIDE_UID.set(uid);
    if matches!(host::running_on(), sunbird::plugin::types::Platform::Android | sunbird::plugin::types::Platform::Ios){return;}
    let o=Options::load();
    if !o.sidebar{return;}
    let Some(uid)=uid else{return;};
    let s=load(uid);
    if native_cards(&s,&o).is_err(){
        clear_sidebar();
        if native_sidebar(&s,&o).is_err(){clear_sidebar();fallback_sidebar(&s,&o);}
    }
}
async fn sidebar_action(tag:u32)->Result<bool,String>{
    let act=SIDE_ACTIONS.with_borrow(|a|a.get(&tag).cloned());
    let Some(act)=act else{return Ok(false);};
    let uid=host::current_user().ok_or("Sign in to Discord first")?;
    if SIDE_UID.get()!=Some(uid){refresh_sidebar();return Ok(true);}
    let mut s=load(uid);
    match act{
        SideAct::Manager=>show_manager()?,
        SideAct::Group(g)=>show_filtered(Some(g))?,
        SideAct::Toggle(g)=>{
            let st=s.styles.entry(g).or_default();
            st.collapsed=!st.collapsed;
            save(uid,&s)?;
        },
        SideAct::Open(id)=>{if let Some(p)=s.pins.iter().find(|p|p.id==id){close_manager();open(p);}},
    }
    Ok(true)
}
fn open(p:&Pin){
    if ui::open_url(&format!("discord://-/channels/@me/{}",p.id)).is_err(){
        ui::copy(&format!("https://discord.com/channels/@me/{}",p.id));ui::toast("DM link copied");
    }
}
async fn group(s:&State)->Option<GroupChoice>{
    let mut labels=vec!["Uncategorized".into()];labels.extend(s.groups.clone());labels.push("+ New category".into());
    let i=pick("Choose category",labels).await?;
    if i==0{Some(GroupChoice::Existing(String::new()))}else if i==s.groups.len()+1{Some(GroupChoice::New)}else{s.groups.get(i-1).cloned().map(GroupChoice::Existing)}
}
async fn add(uid:u64,s:&mut State,mut p:Pin)->Result<(),String>{
    if s.pins.iter().any(|v|v.id==p.id){return Ok(());}
    if s.pins.len()>=300{return Err("Pin limit reached".into());}
    match group(s).await{
        Some(GroupChoice::Existing(g))=>{p.group=g;let name=p.name.clone();s.pins.insert(0,p);save(uid,s)?;ui::toast(&format!("Pinned {name}"));},
        Some(GroupChoice::New)=>category_form(uid,FormAction::Pin(p))?,
        None=>{}
    }
    Ok(())
}
async fn list(uid:u64)->Result<Vec<Pin>,String>{
    let v=get("/users/@me/channels").await?;
    let mut rows=v.as_array().ok_or("DM list is not an array")?.iter().filter_map(|v|dm(v,uid)).collect::<Vec<_>>();
    rows.sort_by(|a,b|recent(b).cmp(&recent(a)));
    Ok(rows)
}
fn recent(p:&Pin)->u64{p.last.parse().or_else(|_|p.id.parse()).unwrap_or(0)}
const PICK_LIMIT:usize=60;
struct Picker {
    uid:u64,
    rows:Vec<Pin>,
    query:String,
    page:usize,
    root_tag:u32,
    input_tag:u32,
    prev_tag:u32,
    next_tag:u32,
    back_tag:u32,
    count:Node,
    list:Node,
    children:Vec<Node>,
    actions:BTreeMap<u32,usize>,
    _mount:Mounted,
}
fn close_picker(){PICKER.set(None);}
fn matches_pin(p:&Pin,query:&str)->bool{
    let text=format!("{} {} {}",p.name,p.search,p.id).to_lowercase();
    query.split_whitespace().all(|word|text.contains(word))
}
fn render_picker(p:&mut Picker)->Result<(),String>{
    let query=p.query.to_lowercase();
    let matches=p.rows.iter().enumerate().filter(|(_,r)|matches_pin(r,&query)).map(|(i,_)|i).collect::<Vec<_>>();
    let pages=matches.len().div_ceil(PICK_LIMIT).max(1);
    p.page=p.page.min(pages-1);
    for node in p.children.drain(..){p.list.remove(&node);}
    p.actions.clear();
    let start=p.page*PICK_LIMIT;
    let end=(start+PICK_LIMIT).min(matches.len());
    p.count.update(&Component::Text(Text{value:format!("{} conversations / page {} of {}",matches.len(),p.page+1,pages),style:TextStyle::Muted,color:None}))?;
    for &i in &matches[start..end]{
        let pin=&p.rows[i];
        let row=Node::create(next_tag(),&Component::Row(Stack{gap:Space::Sm,align:Align::Center,wrap:false}))?;
        let url=if pin.avatar.is_empty(){default_avatar(&pin.id)}else{pin.avatar.clone()};
        if let Ok(avatar)=Node::create(next_tag(),&Component::Image(Image{url,width:32,height:32})){row.insert(&avatar,None);}
        let tag=next_tag();
        let label=format!("{}  ·  {}",short(&pin.name,65),&pin.id[pin.id.len()-4..]);
        let btn=Node::create(tag,&Component::Button(Button{label,icon:None,style:ButtonStyle::Ghost,active:false,disabled:false}))?;
        row.insert(&btn,None);
        p.list.insert(&row,None);
        p.children.push(row);
        p.actions.insert(tag,i);
    }
    if matches.is_empty(){
        let empty=Node::create(next_tag(),&Component::Text(Text{value:"No matching conversations".into(),style:TextStyle::Muted,color:None}))?;
        p.list.insert(&empty,None);p.children.push(empty);
    }
    Ok(())
}
async fn pick_dm(uid:u64,s:&mut State)->Result<(),String>{
    let rows=list(uid).await?.into_iter().filter(|p|!s.pins.iter().any(|v|v.id==p.id)).collect::<Vec<_>>();
    if host::current_user()!=Some(uid){return Err("Account changed".into());}
    close_picker();
    let root_tag=next_tag();let input_tag=next_tag();let prev_tag=next_tag();let next=next_tag();let back_tag=next_tag();
    let root=Node::create(root_tag,&Component::Column(Stack{gap:Space::Md,align:Align::Stretch,wrap:false}))?;
    let input=Node::create(input_tag,&Component::Input(Input{initial:String::new(),placeholder:"Search name, username or ID".into(),style:InputStyle::Search,multiline:false}))?;
    root.insert(&input,None);
    let count=Node::create(next_tag(),&Component::Text(Text{value:String::new(),style:TextStyle::Muted,color:None}))?;
    root.insert(&count,None);
    let scroll=Node::create(next_tag(),&Component::Scroll(Scroll{max_height:Some(420),columns:1}))?;
    let list=stack(&scroll,false,Space::Xs)?;
    root.insert(&scroll,None);
    let footer=stack(&root,true,Space::Sm)?;
    for (tag,label) in [(prev_tag,"Previous"),(next,"Next"),(back_tag,"Back")]{
        footer.insert(&Node::create(tag,&Component::Button(Button{label:label.into(),icon:None,style:ButtonStyle::Secondary,active:false,disabled:false}))?,None);
    }
    let mount=ui::open_page("Pin a DM",&root).map_err(|e|e.name().to_owned())?;
    let mut picker=Picker{uid,rows,query:String::new(),page:0,root_tag,input_tag,prev_tag,next_tag:next,back_tag,count,list,children:Vec::new(),actions:BTreeMap::new(),_mount:mount};
    render_picker(&mut picker)?;
    PICKER.set(Some(picker));
    Ok(())
}
async fn picker_event(tag:u32,event:&Event)->Result<bool,String>{
    enum Decision{Handled,Back,Pin(u64,Pin)}
    let result=PICKER.with_borrow_mut(|slot|->Result<Option<Decision>,String>{
        let Some(p)=slot.as_mut()else{return Ok(None)};
        if host::current_user()!=Some(p.uid){return Ok(Some(Decision::Back));}
        match event{
            Event::Dismissed if tag==p.root_tag=>Ok(Some(Decision::Back)),
            Event::Input(query)|Event::Submit(query) if tag==p.input_tag=>{
                p.query=query.clone();p.page=0;render_picker(p)?;Ok(Some(Decision::Handled))
            },
            Event::Press if tag==p.back_tag=>Ok(Some(Decision::Back)),
            Event::Press if tag==p.prev_tag||tag==p.next_tag=>{
                if tag==p.prev_tag{p.page=p.page.saturating_sub(1)}else{p.page=p.page.saturating_add(1)}
                render_picker(p)?;Ok(Some(Decision::Handled))
            },
            Event::Press=>Ok(p.actions.get(&tag).and_then(|i|p.rows.get(*i)).map(|pin|Decision::Pin(p.uid,pin.clone()))),
            _=>Ok(None),
        }
    })?;
    match result{
        None=>Ok(false),
        Some(Decision::Handled)=>Ok(true),
        Some(Decision::Back)=>{close_picker();show_manager()?;Ok(true)},
        Some(Decision::Pin(uid,pin))=>{
            close_picker();
            if BUSY.replace(true){return Ok(true);}
            let mut s=load(uid);
            let result=add(uid,&mut s,pin).await;
            BUSY.set(false);
            if !FORM.with_borrow(Option::is_some){show_manager()?;}
            result?;Ok(true)
        }
    }
}
async fn edit(uid:u64,s:&mut State,id:&str)->Result<(),String>{
    let Some(i)=s.pins.iter().position(|p|p.id==id)else{return Ok(());};
    let p=s.pins[i].clone();
    let choice=pick(&p.name,["Open DM","Change category","Move to top","Move up","Move down","Copy DM link","Unpin DM","Back"].iter().map(|x|x.to_string()).collect()).await;
    match choice {
        Some(0)=>open(&p),
        Some(1)=>{match group(s).await{Some(GroupChoice::Existing(g))=>{s.pins[i].group=g;save(uid,s)?;},Some(GroupChoice::New)=>category_form(uid,FormAction::Move(p.id.clone()))?,None=>{}}},
        Some(k @ 2..=4)=>{
            let rows=s.pins.iter().enumerate().filter(|(_,v)|v.group==p.group).map(|(i,_)|i).collect::<Vec<_>>();
            let pos=rows.iter().position(|v|*v==i).unwrap_or(0);
            let j=match k{2=>rows.first(),3=>pos.checked_sub(1).and_then(|n|rows.get(n)),_=>rows.get(pos+1)};
            if let Some(&j)=j{if i!=j{if k==2{let p=s.pins.remove(i);s.pins.insert(j,p);}else{s.pins.swap(i,j);}save(uid,s)?;}}
        },
        Some(5)=>{ui::copy(&format!("https://discord.com/channels/@me/{}",p.id));ui::toast("Copied DM link");},
        Some(6)=>{if confirm("Unpin DM?",&p.name,"Unpin").await{s.pins.remove(i);save(uid,s)?;}},
        _=>{}
    }Ok(())
}
async fn action(tag:u32,place:Place)->Result<(),String>{
    let uid=host::current_user().ok_or("Sign in to Discord first")?;
    let mut s=load(uid);
    if tag==2{
        close_manager();
        let ch=place.channel.or_else(||ui::current_place().channel).ok_or("Open a DM first")?;
        let id=ch.to_string();
        if s.pins.iter().any(|p|p.id==id){edit(uid,&mut s,&id).await?;}else{
            let v=get(&format!("/channels/{id}")).await?;
            let p=dm(&v,uid).ok_or("Only DMs and group DMs can be pinned")?;
            add(uid,&mut s,p).await?;
        }
        if !FORM.with_borrow(Option::is_some){show_manager()?;}
    }else if (400..415).contains(&tag){if let Some(g)=s.groups.get((tag-400) as usize).cloned(){show_filtered(Some(g))?;}}else{show_manager()?;}
    Ok(())
}
#[derive(Clone)]
enum Act { New, Add, Refresh, Category(String), Toggle(String), Open(String), Edit(String), Reset, All, Close }
struct Manager { uid:u64, filter:Option<String>, root_tag:u32, actions:BTreeMap<u32,Act>, _mount:Mounted }
fn next_tag()->u32{NEXT.with(|n|{let v=n.get();n.set(v.wrapping_add(1).max(1000));v})}
fn close_manager(){PAGE.set(None);}
fn txt(parent:&Node,value:&str,style:TextStyle,color:Option<u32>)->Result<(),String>{
    parent.insert(&Node::create(next_tag(),&Component::Text(Text{value:value.into(),style,color}))?,None);Ok(())
}
fn stack(parent:&Node,row:bool,gap:Space)->Result<Node,String>{
    let s=Stack{gap,align:if row{Align::Center}else{Align::Stretch},wrap:row};
    let n=Node::create(next_tag(),&if row{Component::Row(s)}else{Component::Column(s)})?;
    parent.insert(&n,None);Ok(n)
}
fn action_btn(parent:&Node,actions:&mut BTreeMap<u32,Act>,label:&str,style:ButtonStyle,action:Act)->Result<(),String>{
    let tag=next_tag();
    let node=Node::create(tag,&Component::Button(Button{label:label.into(),icon:None,style,active:false,disabled:false}))?;
    parent.insert(&node,None);actions.insert(tag,action);Ok(())
}
fn show_manager()->Result<(),String>{show_filtered(None)}
fn show_filtered(filter:Option<String>)->Result<(),String>{
    close_manager();
    let uid=host::current_user().ok_or("Sign in to Discord first")?;
    let s=load(uid);let o=Options::load();
    let tag=next_tag();
    let root=Node::create(tag,&Component::Column(Stack{gap:Space::Md,align:Align::Stretch,wrap:false}))?;
    let mut actions=BTreeMap::new();
    txt(&root,&format!("{} pinned conversations  /  {} categories",s.pins.len(),s.groups.len()),TextStyle::Muted,None)?;
    let toolbar=stack(&root,true,Space::Sm)?;
    action_btn(&toolbar,&mut actions,"+ Pin a DM",ButtonStyle::Primary,Act::Add)?;
    action_btn(&toolbar,&mut actions,"+ Category",ButtonStyle::Secondary,Act::New)?;
    action_btn(&toolbar,&mut actions,"Refresh",ButtonStyle::Secondary,Act::Refresh)?;
    if filter.is_some(){action_btn(&toolbar,&mut actions,"All categories",ButtonStyle::Secondary,Act::All)?;}
    let scroll=Node::create(next_tag(),&Component::Scroll(Scroll{max_height:Some(420),columns:1}))?;
    root.insert(&scroll,None);
    let list=stack(&scroll,false,Space::Md)?;
    let mut groups=vec![String::new()];groups.extend(s.groups.clone());
    if let Some(g)=&filter{groups.retain(|v|v==g);}
    for g in groups{
        let section=stack(&list,false,Space::Sm)?;
        let head=stack(&section,true,Space::Sm)?;
        let rows=s.pins.iter().filter(|p|p.group==g).count();
        let style=s.styles.get(&g);
        let collapsed=style.is_some_and(|s|s.collapsed);
        let name=if g.is_empty(){"Uncategorized"}else{&g};
        txt(&head,&format!("{name} ({rows})"),TextStyle::Heading,style.and_then(|s|s.color))?;
        action_btn(&head,&mut actions,if collapsed{"Expand"}else{"Collapse"},ButtonStyle::Ghost,Act::Toggle(g.clone()))?;
        action_btn(&head,&mut actions,"Customize",ButtonStyle::Secondary,Act::Category(g.clone()))?;
        if !collapsed {
            let mut pins=s.pins.iter().filter(|p|p.group==g).collect::<Vec<_>>();
            if o.recent{pins.sort_by_key(|p|std::cmp::Reverse(recent(p)));}
            if pins.is_empty(){txt(&section,"No pinned DMs yet. Use + Pin a DM to add one.",TextStyle::Muted,None)?;}
            for p in pins{
                let row=stack(&section,true,Space::Sm)?;
                action_btn(&row,&mut actions,&p.name,ButtonStyle::Secondary,Act::Open(p.id.clone()))?;
                action_btn(&row,&mut actions,"Manage",ButtonStyle::Ghost,Act::Edit(p.id.clone()))?;
            }
        }
        section.insert(&Node::create(next_tag(),&Component::Divider)?,None);
    }
    let footer=stack(&root,true,Space::Sm)?;
    action_btn(&footer,&mut actions,"Unpin all",ButtonStyle::Danger,Act::Reset)?;
    action_btn(&footer,&mut actions,"Close",ButtonStyle::Secondary,Act::Close)?;
    let mounted=ui::open_page("Pinned DMs",&root).map_err(|e|e.name().to_owned())?;
    PAGE.set(Some(Manager{uid,filter,root_tag:tag,actions,_mount:mounted}));Ok(())
}
async fn colors(uid:u64,g:&str)->Result<(),String>{
    let labels=["Default","Red","Orange","Yellow","Green","Teal","Blue","Blurple","Purple","Pink","Back"];
    let colors=[None,Some(0xED4245),Some(0xF59E42),Some(0xFEE75C),Some(0x57F287),Some(0x2DD4BF),Some(0x60A5FA),Some(0x8B95FF),Some(0xC084FC),Some(0xF472B6)];
    if let Some(i)=pick("Category color",labels.iter().map(|v|v.to_string()).collect()).await {
        if let Some(&c)=colors.get(i){let mut s=load(uid);s.styles.entry(g.into()).or_default().color=c;save(uid,&s)?;}
    }
    Ok(())
}
async fn custom(uid:u64,g:String)->Result<(),String>{
    let title=if g.is_empty(){"Uncategorized"}else{&g};
    let mut opts=vec!["Change color".into(),"Collapse / expand".into()];
    if !g.is_empty(){opts.extend(["Rename category".into(),"Move up".into(),"Move down".into(),"Delete category".into()]);}
    opts.push("Back".into());
    let mut s=load(uid);
    match pick(title,opts).await {
        Some(0)=>colors(uid,&g).await?,
        Some(1)=>{let st=s.styles.entry(g.clone()).or_default();st.collapsed=!st.collapsed;save(uid,&s)?;},
        Some(2) if !g.is_empty()=>category_form(uid,FormAction::Rename(g))?,
        Some(i @ 3..=4) if !g.is_empty()=>{if let Some(at)=s.groups.iter().position(|v|v==&g){let j=if i==3{at.checked_sub(1)}else{Some(at+1).filter(|v|*v<s.groups.len())};if let Some(j)=j{s.groups.swap(at,j);save(uid,&s)?;}}},
        Some(5) if !g.is_empty()=>{if confirm("Delete category?","Its pinned DMs move to Uncategorized.","Delete").await{s.groups.retain(|v|v!=&g);s.styles.remove(&g);for p in &mut s.pins{if p.group==g{p.group.clear();}}save(uid,&s)?;}},
        _=>{}
    }Ok(())
}
async fn manager_action(tag:u32)->Result<bool,String>{
    let ctx=PAGE.with_borrow(|p|p.as_ref().and_then(|p|p.actions.get(&tag).cloned().map(|a|(p.uid,p.filter.clone(),a))));
    let Some((uid,filter,act))=ctx else{return Ok(false);};
    if host::current_user()!=Some(uid){close_manager();return Err("Account changed".into());}
    let mut s=load(uid);
    match act {
        Act::Toggle(g)=>{let st=s.styles.entry(g).or_default();st.collapsed=!st.collapsed;save(uid,&s)?;show_filtered(filter)?;},
        Act::All=>show_manager()?,
        Act::Close=>close_manager(),
        Act::Open(id)=>{if let Some(p)=s.pins.iter().find(|p|p.id==id){close_manager();open(p);}},
        Act::New=>category_form(uid,FormAction::Create)?,
        Act::Add=>{close_manager();if let Err(err)=pick_dm(uid,&mut s).await{show_manager()?;return Err(err);}},
        Act::Edit(id)=>{close_manager();let result=edit(uid,&mut s,&id).await;if !FORM.with_borrow(Option::is_some){show_manager()?;}result?;},
        Act::Category(g)=>{close_manager();let result=custom(uid,g).await;if !FORM.with_borrow(Option::is_some){show_manager()?;}result?;},
        Act::Refresh=>{let rows=list(uid).await?;for p in &mut s.pins{if let Some(v)=rows.iter().find(|v|v.id==p.id){p.name=v.name.clone();p.last=v.last.clone();p.avatar=v.avatar.clone();p.search=v.search.clone();}}save(uid,&s)?;show_filtered(filter)?;},
        Act::Reset=>{close_manager();if confirm("Unpin all DMs?","Only local shortcuts will be removed.","Unpin all").await{s.pins.clear();save(uid,&s)?;}show_manager()?;},
    }
    Ok(true)
}
struct PinDMs;
#[sunbird_sdk::plugin(settings:Options,grants:[discord_read],description:"Native pinned DM buttons, categories and persistent conversation shortcuts for Phoenix",version:"2.4.1",author:"Vyperia (inspired by DevilBro)")]
impl Plugin for PinDMs {
    async fn init()->Result<(),String>{sync(Options::load());host::defer(900,0);Ok(())}
    async fn deferred(tag:u32,_id:u64){if tag==900{loop{host::sleep(4000).await;if SIDE_UID.get()!=host::current_user(){refresh_sidebar();}}}}
    async fn setting_changed(_key:OptionsKey,o:Options){sync(o);}
    async fn ui_event(tag:u32,event:Event,place:Place){
        match picker_event(tag,&event).await{Ok(true)=>return,Err(e)=>{ui::toast(&format!("PinDMs: {e}"));return},Ok(false)=>{}}
        match (tag,&event){
            (100,Event::Dismissed)|(105,Event::Press)=>{close_form();if let Err(e)=show_manager(){ui::toast(&e);}return;},
            (103,Event::Input(v))=>{FORM.with_borrow_mut(|f|{if let Some(f)=f{f.name=v.clone();}});return;},
            (103,Event::Submit(v))=>{FORM.with_borrow_mut(|f|{if let Some(f)=f{f.name=v.clone();}});if let Err(e)=submit_form(){ui::toast(&e);}return;},
            (106,Event::Press)=>{if let Err(e)=submit_form(){ui::toast(&e);}return;},
            _=>{}
        }
        if matches!(event,Event::Dismissed)&&PAGE.with_borrow(|p|p.as_ref().is_some_and(|p|p.root_tag==tag)){close_manager();return;}
        if !matches!(event,Event::Press)||FORM.with_borrow(Option::is_some)||BUSY.replace(true){return;}
        if tag>=1000 {
            match sidebar_action(tag).await{Ok(false)=>{if let Err(e)=manager_action(tag).await{ui::toast(&format!("PinDMs: {e}"));}},Err(e)=>ui::toast(&format!("PinDMs: {e}")),_=>{}}
            BUSY.set(false);return;
        }
        if !matches!(tag,1|2)&&!(400..415).contains(&tag){BUSY.set(false);return;}
        if let Err(e)=action(tag,place).await{ui::toast(&format!("PinDMs: {e}"));}
        BUSY.set(false);
    }
}





