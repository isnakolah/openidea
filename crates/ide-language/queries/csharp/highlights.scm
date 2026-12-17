; Drawn over the C# stream mode, which knows keywords, strings and comments but not what a name
; is; Roslyn's semantic colours replace these once it answers. The last matching pattern wins.

; Types where a type is written.
(_ type: (identifier) @type)
(generic_name (identifier) @type)
(type_argument_list (identifier) @type)
(base_list (identifier) @type)
(as_expression right: (identifier) @type)
(is_expression right: (identifier) @type)
(object_creation_expression type: (identifier) @type)
(object_creation_expression type: (generic_name (identifier) @type))
(_ type: (qualified_name name: (identifier) @type))

; Namespaces.
(using_directive (identifier) @namespace)
(using_directive (qualified_name) @namespace)
(namespace_declaration name: (_) @namespace)
(file_scoped_namespace_declaration name: (_) @namespace)

; Declarations.
(class_declaration name: (identifier) @type)
(interface_declaration name: (identifier) @type)
(struct_declaration name: (identifier) @type)
(record_declaration name: (identifier) @type)
(enum_declaration name: (identifier) @type)
(delegate_declaration name: (identifier) @type)
(type_parameter name: (identifier) @type)
(constructor_declaration name: (identifier) @type)
(method_declaration name: (identifier) @function.definition)
(local_function_statement name: (identifier) @function.definition)
(property_declaration name: (identifier) @property)
(event_declaration name: (identifier) @property)
(field_declaration (variable_declaration (variable_declarator name: (identifier) @property)))
(enum_member_declaration name: (identifier) @constant)

; Calls.
(invocation_expression function: (identifier) @function)
(invocation_expression function: (generic_name (identifier) @function))
(invocation_expression function: (member_access_expression name: (identifier) @function))
(invocation_expression function: (member_access_expression name: (generic_name (identifier) @function)))

; Attributes.
(attribute name: (identifier) @attribute)
(attribute name: (qualified_name name: (identifier) @attribute))
