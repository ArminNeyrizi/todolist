import "@testing-library/jest-dom";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import DaymarkWorkspace from "../components/daymark/workspace";
import {blankOrganizer,blankDetails,STORAGE_KEY,parseTags,taskAlarmAt,taskAlarmKey,type Task,type Workspace} from "../components/daymark/types";
jest.mock("../components/actions/logout-action",()=>({logout:jest.fn()}));
beforeEach(()=>{localStorage.clear();sessionStorage.clear();Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.setAttribute("open","")}});Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.removeAttribute("open")}});let seq=0;Object.defineProperty(window.crypto,"randomUUID",{configurable:true,value:()=>`12345678-1234-4234-8234-${String(++seq).padStart(12,"0")}`});localStorage.setItem(STORAGE_KEY,JSON.stringify({tasks:[],projects:[],organizer:blankOrganizer()}))});
test("task form exposes schedule, early alarm and tags",async()=>{
 render(<DaymarkWorkspace/>);
 await waitFor(()=>expect(screen.getAllByRole("button",{name:"New task"})[0]).toBeEnabled());
 fireEvent.click(screen.getAllByRole("button",{name:"New task"})[0]);
 const dialog=within(screen.getByRole("dialog"));
 fireEvent.change(dialog.getByPlaceholderText("Task name"),{target:{value:"Study early"}});
 fireEvent.change(dialog.getByLabelText("Task time"),{target:{value:"09:30"}});
 fireEvent.change(dialog.getByLabelText("Task alarm"),{target:{value:"15"}});
 fireEvent.change(dialog.getByLabelText("Labels (comma-separated)"),{target:{value:"#study, exam, study"}});
 fireEvent.click(dialog.getByRole("button",{name:"Save task"}));
 await waitFor(()=>{const ws:Workspace=JSON.parse(localStorage.getItem(STORAGE_KEY)!);expect(ws.tasks[0].details).toMatchObject({time:"09:30",reminder:true,reminder_minutes:15,tags:["study","exam"]})});
 fireEvent.click(screen.getAllByRole("button",{name:"Tags"})[0]);
 expect(await screen.findByText("Tag library")).toBeInTheDocument();
 expect(within(document.querySelector(".dm-tag-center") as HTMLElement).getByText("Study early")).toBeInTheDocument();
});
test("tag normalization and alarms that cross midnight",()=>{
 expect(parseTags("#study،  درس, study,  , #project")).toEqual(["study","درس","project"]);
 const task:Task={id:"a",title:"Review",description:"",due_date:"2027-01-15",priority:4,project_id:null,completed:false,completed_at:null,details:{...blankDetails(),time:"00:10",reminder:true,reminder_minutes:30}};
 expect(taskAlarmAt(task)).toBe(new Date("2027-01-14T23:40").getTime());
 expect(taskAlarmKey(task)).toBe("a:2027-01-15:00:10:30");
 expect(taskAlarmAt({...task,completed:true})).toBeNull();
});
