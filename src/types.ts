export type SetEntry={id:string;weightKg:number;reps:number;completed:boolean};
export type Exercise={id:string;name:string;muscleGroup:string;custom:boolean};
export type WorkoutExercise={id:string;exerciseId:string;sets:SetEntry[]};
export type Workout={id:string;startedAt:string;finishedAt?:string;note?:string;exercises:WorkoutExercise[]};
