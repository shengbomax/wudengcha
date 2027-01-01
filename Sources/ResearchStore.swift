import Foundation
import JavaScriptCore
import CryptoKit
import SQLite3

/// Local project store. One transaction contains the full project. Keep the
/// previous body within the same transaction so a failed save can be retried.
final class ResearchStore {
    private var db: OpaquePointer?
    private let url: URL
    static var location: URL {
        FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("雾灯查",isDirectory:true).appendingPathComponent("research-v3.sqlite")
    }
    init(url:URL) { self.url=url }
    deinit { if let db { sqlite3_close(db) } }
    private func ensure() throws {
        guard db==nil else{return}
        try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        guard sqlite3_open_v2(url.path,&db,SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_FULLMUTEX,nil)==SQLITE_OK else {
            if let db {sqlite3_close(db)}
            db=nil
            throw AIError("无法打开本机项目库。")
        }
        do {
            sqlite3_busy_timeout(db,2000)
            _=try query("PRAGMA trusted_schema=OFF")
            _=try query("PRAGMA synchronous=FULL")
            _=try query("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY,body TEXT NOT NULL,previous TEXT,archived INTEGER NOT NULL DEFAULT 0)")
            try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:url.path)
        } catch {
            sqlite3_close(db);db=nil
            throw error
        }
    }
    private func query(_ sql:String,_ args:[String]=[])throws->[[String:String]]{
        var statement:OpaquePointer?
        guard sqlite3_prepare_v2(db,sql,-1,&statement,nil)==SQLITE_OK,let statement else {throw AIError("项目库结构异常，请从本机备份恢复。")}
        defer{sqlite3_finalize(statement)}
        for (i,text) in args.enumerated(){
            let transient=unsafeBitCast(-1,to:sqlite3_destructor_type.self)
            guard sqlite3_bind_text(statement,Int32(i+1),text,-1,transient)==SQLITE_OK else {throw AIError("无法保存这项修改。")}
        }
        var rows=[[String:String]]()
        while true {
            let code=sqlite3_step(statement)
            if code==SQLITE_DONE{return rows}
            guard code==SQLITE_ROW else{throw AIError("无法读写本机项目库，请检查可用空间。")}
            var row=[String:String]()
            for i in 0..<sqlite3_column_count(statement) {
                if let data=sqlite3_column_text(statement,i) {
                    row[String(cString:sqlite3_column_name(statement,i))]=String(cString:data)
                }
            }
            rows.append(row)
        }
    }
    func call(_ raw:String)->String {
        do {
            guard let data=try JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any] else {throw AIError("命令无效。")}
            let result:Any
            let id=data["id"] as? String ?? ""
            switch data["action"] as? String {
            case "uuid": result=UUID().uuidString
            case "all":
                if !FileManager.default.fileExists(atPath:url.path) {result=[[String:String]]()}
                else{
                    try ensure()
                    result=try query("SELECT id,body FROM projects WHERE archived=? ORDER BY rowid DESC",[data["archived"] as? Bool==true ? "1":"0"])
                }
            case "get":
                try ensure()
                let key=data["previous"] as? Bool==true ? "previous":"body"
                guard let row=try query("SELECT "+key+" FROM projects WHERE id=?",[id]).first?[key] else{throw AIError("没有可用的项目或上一版备份。")}
                result=row
            case "put":
                guard let body=data["body"] as? String,body.utf8.count<=24_000_000,UUID(uuidString:id) != nil else {throw AIError("项目过大或标识错误。")}
                try ensure()
                _=try query("BEGIN IMMEDIATE")
                do {
                    _=try query("INSERT INTO projects(id,body) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET previous=projects.body,body=excluded.body WHERE projects.archived=0",[id,body])
                    guard sqlite3_changes(db)==1 else{throw AIError("项目已归档。")}
                    _=try query("COMMIT")
                } catch {
                    _=try? query("ROLLBACK")
                    throw error
                }
                result=true
            case "archive":
                try ensure()
                _=try query("UPDATE projects SET archived=? WHERE id=?",[data["archived"] as? Bool==true ? "1":"0",id])
                result=true
            default: throw AIError("不支持此命令。")
            }
            return try ResearchRuntime.encode(["value":result])
        } catch {
            return #"{"error":"本机项目库读写失败或没有可恢复版本。原文件已保留。"}"#
        }
    }
}

final class ResearchRuntime {
    let context:JSContext
    let handler:JSValue
    // The shared phone table is a data file. Verify the exact bundled
    // version, then use JSON.parse on the data portion only, never eval.
    private func loadPhoneTable()throws {
        let invalid=AIError("无法读取本机电话号段数据。")
        guard let url=Bundle.main.url(forResource:"ResearchPhoneData",withExtension:"js") else {throw invalid}
        let file=try FileHandle(forReadingFrom:url)
        defer {try? file.close()}
        guard let data=try file.read(upToCount:PuerScripts.phoneSize+1),
              data.count==PuerScripts.phoneSize,
              SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined()==PuerScripts.phoneDigest,
              let text=String(data:data,encoding:.utf8),
              let start=text.range(of:"\nconst ResearchPhoneData=")?.upperBound,
              let end=text[start...].firstIndex(of:"\n") else {throw invalid}
        let payload=String(text[start..<end])
        guard let table=context.objectForKeyedSubscript("JSON")?.invokeMethod("parse",withArguments:[payload]),
              table.isObject,context.exception==nil else{context.exception=nil;throw invalid}
        context.setObject(table,forKeyedSubscript:"ResearchPhoneData" as NSString)
        guard context.exception==nil else{context.exception=nil;throw invalid}
    }
    static func encode(_ object:Any)throws->String {
        String(decoding:try JSONSerialization.data(withJSONObject:object,options:[.withoutEscapingSlashes,.fragmentsAllowed]),as:UTF8.self)
    }
    init(url:URL=ResearchStore.location) throws {
        guard let js=JSContext() else {throw AIError("无法启动工作台。")}
        context=js
        for script in PuerScripts.workspace {
            js.evaluateScript(script)
            guard js.exception==nil else {throw AIError("工作台脚本载入失败。")}
        }
        let store=ResearchStore(url:url)
        let bridge:@convention(block) (String)->String = {raw in store.call(raw)}
        js.setObject(bridge,forKeyedSubscript:"nativeStore" as NSString)
        let body="""
        ResearchDesk.create(ResearchCore, request=>{
            const reply=JSON.parse(nativeStore(JSON.stringify(request)))
            if(reply.error)throw Error(reply.error)
            return reply.value
        },ResearchWord).invoke
        """
        guard let fn=js.evaluateScript(body),fn.isObject,js.exception==nil else{throw AIError("项目服务启动失败。")}
        handler=fn
    }
    private var phoneLoaded=false
    @discardableResult func call(_ op:String,_ data:[String:Any]=[:])throws->Any {
        if op=="personalPhone",!phoneLoaded {
            try loadPhoneTable()
            phoneLoaded=true
        }
        let input=try Self.encode(["op":op,"data":data])
        guard let value=handler.call(withArguments:[input])?.toString(),context.exception==nil,
              let reply=try JSONSerialization.jsonObject(with:Data(value.utf8)) as? [String:Any] else{
            throw AIError("工作台未能完成本次操作。")
        }
        if let error=reply["error"] as? String {throw AIError(error)}
        return reply["value"] ?? NSNull()
    }
    @discardableResult func desktop(_ action:String,_ data:[String:Any]=[:])throws->Any {
        try call("desktop",["action":action,"data":data])
    }
    @MainActor static let rules: JSContext? = {
        guard let js=JSContext() else{return nil}
        js.evaluateScript(PuerScripts.core)
        return js.exception==nil ? js:nil
    }()
    @MainActor static func ranked(_ hits:[WebHit],task:String,terms:[String],scope:String)->[WebHit] {
        guard let fn=rules?.evaluateScript("ResearchCore.rank") else{return hits}
        var items=hits
        for i in items.indices {
            let item=items[i]
            let row:[String:Any]=["url":item.id,"title":item.heading,"snippet":item.snippet,
                                   "trustedWork":item.trustedWork,"fork":item.isFork,"excluded":item.focus.rejected]
            let rank=fn.call(withArguments:[row,task,terms,scope])
            items[i].rankReasons=rank?.forProperty("reasons")?.toArray() as? [String] ?? []
            items[i].rankScore=Int(rank?.forProperty("score")?.toInt32() ?? 0) + min(32,item.focus.score)
                + (item.level >= .profile ? 12 : 0) + (item.matchedTerms.count>1 ? 5:0)
        }
        return items.sorted { a,b in
            if a.focus.rejected != b.focus.rejected {return b.focus.rejected}
            if a.rankScore != b.rankScore {return a.rankScore > b.rankScore}
            if a.level != b.level {return a.level>b.level}
            return a.key < b.key
        }
    }
}
