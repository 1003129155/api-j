export interface ApiEndpoint {
    id: string;
    sourceKey: string;
    operationId: string;
    controllerClass: string;
    javaMethod: string;
    path: string;
    method: string;
    description?: string;
    parameters: ApiParameter[];
    responseType?: string;
    group: string;
    location: {
        filePath: string;
        line: number;
        character: number;
    };
    responses: any;
    schemas?: any;
    requestBody?: any;
    contextValue?: string;
}

export interface ApiParameter {
    name: string;
    parameterType: string;
    type: string;
    in?: "path" | "query" | "header" | "cookie";
    schema?: unknown;
    required: boolean;
    description?: string;
    object?: object;
}

export interface Definition {
    type: string;
    properties: {
        [key: string]: {
            type: string;
            format?: string;
            description?: string;
        };
    };
    xml?: {
        name: string;
    };
}

export interface Definitions {
    [key: string]: Definition;
}
